const request = require('supertest');
const { createApp } = require('../src/app');
const { createSessions } = require('../src/services/session.service');

const origin = 'http://127.0.0.1:3000';
const secret = 'notifications-test-secret'.repeat(2);
const user = { id: 8, role: 'student', fullName: 'Fixture', email: 'fixture@example.test' };
const base = '/api/notifications';
let cookie;
createSessions(secret, true).start({ cookie: (name, value) => { cookie = `${name}=${value}`; } }, user.id);

function fixture() {
  const notifications = {
    list: jest.fn(async () => ({ data: [], meta: { page: 1, pageSize: 10, total: 0 } })),
    unreadCount: jest.fn(async () => 4), markRead: jest.fn(), markAllRead: jest.fn(async () => 4),
  };
  const app = createApp({ auth: { User: { findByPk: async () => user }, config: { secret, origins: new Set([origin]) } }, notifications });
  const get = (path) => request(app).get(path).set('Cookie', cookie);
  const patch = (path) => request(app).patch(path).set('Cookie', cookie).set('Origin', origin);
  return { app, notifications, get, patch };
}

test('uses verified session ownership and matches the dedicated read routes', async () => {
  const { app, notifications, get, patch } = fixture();
  await request(app).get(base).expect('Cache-Control', 'no-store').expect(401);
  await get(base).expect(200);
  expect(notifications.list).toHaveBeenCalledWith(user, { status: 'all', page: 1, pageSize: 10 });
  await get(`${base}?status=unread&page=2&pageSize=50`).expect(200);
  expect(notifications.list).toHaveBeenLastCalledWith(user, { status: 'unread', page: 2, pageSize: 50 });
  await get(`${base}/unread-count`).expect(200, { data: { count: 4 } });
  await patch(`${base}/read-all`).expect(200, { data: { updated: 4 } });
  await patch(`${base}/9/read`).expect(204, '');
  expect(notifications.markAllRead).toHaveBeenCalledWith(user.id);
  expect(notifications.markRead).toHaveBeenCalledWith(user.id, 9);
  await request(app).post(base).set('Cookie', cookie).set('Origin', origin).expect(404);
});

test.each(['status=seen', 'page=0', 'pageSize=51', 'page=1&page=2', 'recipientId=1', 'status=%FF'])('rejects list query %s', async (query) => {
  const { get, notifications } = fixture();
  await get(`${base}?${query}`).expect(400);
  expect(notifications.list).not.toHaveBeenCalled();
});

test('rejects untrusted origin, unexpected body or query, and invalid identifiers before changing data', async () => {
  const { patch, notifications, get } = fixture();
  await patch(`${base}/9/read`).set('Origin', 'https://outside.example.test').expect(403);
  await patch(`${base}/read-all`).send({ recipientId: 5 }).expect(400);
  await patch(`${base}/9/read?readAt=now`).expect(400);
  await patch(`${base}/4294967296/read`).expect(400);
  await get(`${base}/unread-count?page=1`).expect(400);
  expect(notifications.markRead).not.toHaveBeenCalled();
  expect(notifications.markAllRead).not.toHaveBeenCalled();
});

test('binds optional viewer expectations to the cookie before reading or changing any notifications', async () => {
  const { get, patch, notifications } = fixture();
  await get(base).set('X-AcademicFlow-Viewer', 'student:7').expect(409);
  await get(`${base}/unread-count`).set('X-AcademicFlow-Viewer', 'advisor:8').expect(409);
  await patch(`${base}/read-all`).set('X-AcademicFlow-Viewer', 'student:7').expect(409);
  await patch(`${base}/1/read`).set('X-AcademicFlow-Viewer', 'student:7').expect(409);
  for (const operation of Object.values(notifications)) expect(operation).not.toHaveBeenCalled();
  await get(base).set('X-AcademicFlow-Viewer', 'student:8').expect(200);
});
