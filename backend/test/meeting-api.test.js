const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createApp } = require('../src/app');

const secret = randomBytes(32).toString('hex');
const roles = { 1: 'student', 2: 'advisor', 3: 'observer' };

function session(id) {
  const token = jwt.sign({}, secret, {
    algorithm: 'HS256', issuer: 'academicflow', audience: 'academicflow-web', subject: String(id), expiresIn: 60,
  });
  return `academicflow_session=${token}`;
}

let app;
let meetings;
beforeEach(() => {
  meetings = { list: jest.fn() };
  const User = { findByPk: async (id) => roles[id] ? { id, role: roles[id] } : null };
  app = createApp({ database: {}, localHttp: true, auth: { User, config: { secret, origins: new Set() } }, meetings });
});

test('meeting list requires a session and an allowed account role', async () => {
  await request(app).get('/api/meetings?status=invalid').expect('Cache-Control', 'no-store').expect(401);
  await request(app).get('/api/meetings').set('Cookie', session(3)).expect(403);
  expect(meetings.list).not.toHaveBeenCalled();
});

test('passes the current student identity and pagination defaults', async () => {
  const payload = { data: [], meta: { page: 1, pageSize: 10, total: 0 } };
  meetings.list.mockResolvedValue(payload);
  await request(app).get('/api/meetings').set('Cookie', session(1)).expect('Cache-Control', 'no-store').expect(200, payload);
  expect(meetings.list).toHaveBeenCalledWith(expect.objectContaining({ id: 1, role: 'student' }), {
    projectId: undefined, status: undefined, page: 1, pageSize: 10,
  });
});

test('passes combined filters and numeric pagination using the current advisor identity', async () => {
  const payload = { data: [], meta: { page: 2, pageSize: 50, total: 16 } };
  meetings.list.mockResolvedValue(payload);
  await request(app).get('/api/meetings?projectId=24&status=approved&page=002&pageSize=50').set('Cookie', session(2)).expect(200, payload);
  expect(meetings.list).toHaveBeenCalledWith(expect.objectContaining({ id: 2, role: 'advisor' }), {
    projectId: 24, status: 'approved', page: 2, pageSize: 50,
  });
});

test.each([
  'projectId=0', 'projectId=4294967296', 'projectId=1e2', 'projectId=', 'projectId=1&%70rojectId=2',
  'status=active', 'status=Pending', 'status=', 'status=pending&status=approved', 'status=%FF',
  'page=-1', 'page=4294967296', 'pageSize=1.5', 'pageSize=51', 'pageSize[]=2', 'pageSize=0',
  'studentId=2', 'advisorId=1', 'sort=asc', 'status=%',
])('rejects invalid list query before calling the service (%s)', async (query) => {
  const response = await request(app).get(`/api/meetings?${query}`).set('Cookie', session(1)).expect(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(meetings.list).not.toHaveBeenCalled();
});

test('keeps meeting writes outside the listing route', async () => {
  await request(app).post('/api/projects/1/meetings').set('Cookie', session(1)).expect(404);
  await request(app).patch('/api/meetings/1/status').set('Cookie', session(2)).expect(404);
  expect(meetings.list).not.toHaveBeenCalled();
});
