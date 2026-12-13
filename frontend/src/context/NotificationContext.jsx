import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { createNotificationsApi } from '../api/notifications.js';
import { notificationRefreshMs } from '../workspace/notifications.js';
import { createNotificationStore, idleNotificationWrite, loadingNotifications } from '../workspace/notification-store.js';
import { useAuth } from './AuthContext.jsx';

const NotificationContext = createContext(null);
const noopSubscribe = () => () => {};

export function NotificationProvider({ children }) {
  const { session, verifyingSession, refreshSession } = useAuth();
  const id = session.status === 'authenticated' ? session.user.id : null;
  const role = session.status === 'authenticated' ? session.user.role : null;
  const store = useMemo(() => id === null ? null
    : createNotificationStore(createNotificationsApi({ id, role }), refreshSession), [id, role, refreshSession]);
  useLayoutEffect(() => {
    if (!store) return;
    store.activate();
    return store.suspend;
  }, [store]);

  useEffect(() => {
    if (!store || verifyingSession) return;
    function refreshVisible() {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) store.refreshActive();
    }
    // AuthContext already coalesces focus, visibility and connectivity into one session check.
    store.activate();
    const timer = window.setInterval(refreshVisible, notificationRefreshMs);
    return () => window.clearInterval(timer);
  }, [store, verifyingSession]);

  return <NotificationContext.Provider value={store}>{children}</NotificationContext.Provider>;
}

export function useNotificationResource(path) {
  const store = useContext(NotificationContext);
  const subscribe = useCallback((listener) => store?.subscribe(path, listener) ?? noopSubscribe(), [store, path]);
  const read = useCallback(() => store?.snapshot(path) ?? loadingNotifications, [store, path]);
  const state = useSyncExternalStore(subscribe, read);
  return { ...state, reload: store?.refreshActive };
}

export function useNotificationWrite() {
  const store = useContext(NotificationContext);
  const read = useCallback(() => store?.writeSnapshot() ?? idleNotificationWrite, [store]);
  const state = useSyncExternalStore(store?.subscribeWrite ?? noopSubscribe, read);
  return { ...state, pending: !store || state.pending, markRead: store?.markRead };
}
