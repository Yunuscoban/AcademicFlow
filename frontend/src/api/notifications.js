import { requestJson } from './http.js';
import { WorkspaceError } from './workspace.js';
import { unreadNotificationPath } from '../workspace/notifications.js';

export function createNotificationsApi({ id, role }) {
  const headers = { 'X-AcademicFlow-Viewer': `${role}:${id}` };

  async function request(path, method, signal) {
    const { response, payload } = await requestJson(`/api${path}`, { method, headers, signal })
      .catch(() => { throw new WorkspaceError('NETWORK_ERROR'); });
    if (!response.ok) throw new WorkspaceError(payload?.error?.code, response.status);
    return { status: response.status, payload };
  }

  return {
    async read(path, signal) {
      const { status, payload } = await request(path, 'GET', signal);
      const valid = path === unreadNotificationPath ? Number.isSafeInteger(payload?.data?.count) && payload.data.count >= 0
        : Array.isArray(payload?.data) && Number.isSafeInteger(payload.meta?.total) && Number.isSafeInteger(payload.meta?.unreadTotal)
          && (!path.includes('includePreview=1') || Array.isArray(payload.preview));
      if (status !== 200 || !valid) throw new WorkspaceError('UNEXPECTED_RESPONSE', status);
      return payload;
    },
    async markRead(id, signal) {
      const { status, payload } = await request(id == null ? '/notifications/read-all' : `/notifications/${id}/read`, 'PATCH', signal);
      const valid = id == null ? status === 200 && Number.isSafeInteger(payload?.data?.updated) : status === 204;
      if (!valid) throw new WorkspaceError('UNEXPECTED_RESPONSE', status);
      return payload?.data?.updated;
    },
  };
}
