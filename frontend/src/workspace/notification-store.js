import { notificationPreview, unreadNotificationPath } from './notifications.js';

export const loadingNotifications = Object.freeze({ pending: true, data: null, error: null });
export const idleNotificationWrite = Object.freeze({ pending: false, error: null, message: '' });

export function createNotificationStore(api, refreshSession) {
  const resources = new Map();
  const writeListeners = new Set();
  let enabled = false;
  let scheduled = false;
  let current;
  let mutation;
  let writeState = idleNotificationWrite;

  function updateResources(makeState) {
    const changed = [];
    for (const [key, resource] of resources) {
      const state = makeState(key, resource.state);
      if (state === resource.state) continue;
      resource.state = state;
      changed.push(resource);
    }
    // Publish counter, page and preview before notifying any subscriber.
    for (const resource of changed) resource.listeners.forEach((listener) => listener());
  }

  function updateWrite(state) {
    writeState = state;
    writeListeners.forEach((listener) => listener());
  }

  function cancelRead() {
    current?.controller.abort();
    current = null;
  }

  function suspend() {
    enabled = false;
    cancelRead();
    updateResources(() => loadingNotifications);
    mutation?.abort();
    mutation = null;
    updateWrite(idleNotificationWrite);
  }

  function shouldVerify(error) {
    if (error.status !== 401 && error.code !== 'NOTIFICATION_SESSION_CHANGED') return false;
    suspend();
    refreshSession();
    return true;
  }

  function demand() {
    const history = [...resources.keys()].find((key) => key === '/notifications' || key.startsWith('/notifications?'));
    const preview = resources.has(notificationPreview);
    if (history) return {
      history,
      path: preview && history !== '/notifications' ? `${history}&includePreview=1` : history,
    };
    if (preview) return { path: '/notifications' };
    return resources.has(unreadNotificationPath) ? { path: unreadNotificationPath } : {};
  }

  async function refreshActive() {
    if (!enabled || mutation) return;
    const { path } = demand();
    if (current?.path === path) return;
    cancelRead();
    if (!path) return;
    const controller = new AbortController();
    current = { path, controller };
    updateResources((_key, state) => ({ ...state, pending: true }));
    try {
      const result = await api.read(path, controller.signal);
      const selected = demand();
      if (controller.signal.aborted || selected.path !== path) return;
      updateResources((key, state) => {
        let data;
        if (key === unreadNotificationPath) data = path === key ? result : { data: { count: result.meta.unreadTotal } };
        else if (key === notificationPreview) data = { data: result.preview ?? result.data.slice(0, 4) };
        else if (key === selected.history) data = result;
        else return state;
        return { data, pending: false, error: null };
      });
    } catch (error) {
      if (!controller.signal.aborted && demand().path === path && !shouldVerify(error)) {
        updateResources(() => ({ data: null, pending: false, error }));
      }
    } finally {
      if (current?.controller === controller) current = null;
    }
  }

  function scheduleRead() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      refreshActive();
    });
  }

  async function markRead(id) {
    if (!enabled || mutation || current) return;
    const controller = new AbortController();
    mutation = controller;
    updateWrite({ pending: true, error: null, message: '' });
    let message = '';
    let error = null;
    try {
      const updated = await api.markRead(id, controller.signal);
      message = id != null ? 'Bildirim okundu olarak işaretlendi.'
        : updated ? `${updated} bildirim okundu olarak işaretlendi.` : 'İşaretlenecek bildirim bulunamadı.';
    } catch (failure) {
      if (controller.signal.aborted || shouldVerify(failure)) return;
      error = failure;
    } finally {
      if (mutation === controller) {
        mutation = null;
        refreshActive();
        updateWrite({ pending: false, error, message });
      }
    }
  }

  return {
    activate() { enabled = true; scheduleRead(); },
    suspend, refreshActive, markRead,
    snapshot: (path) => resources.get(path)?.state ?? loadingNotifications,
    subscribe(path, listener) {
      let resource = resources.get(path);
      if (!resource) {
        resource = { state: loadingNotifications, listeners: new Set() };
        resources.set(path, resource);
        scheduleRead();
      }
      resource.listeners.add(listener);
      return () => {
        resource.listeners.delete(listener);
        if (resource.listeners.size) return;
        resources.delete(path);
        scheduleRead();
      };
    },
    writeSnapshot: () => writeState,
    subscribeWrite(listener) {
      writeListeners.add(listener);
      return () => writeListeners.delete(listener);
    },
  };
}
