const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createApp } = require('../src/app');

const secret = randomBytes(32).toString('hex');
const origin = 'http://127.0.0.1:8080';
const roles = { 1: 'student', 2: 'advisor', 3: 'observer' };
const key = 'a'.repeat(32);
const times = { startsAt: '2032-02-29T10:30:00.1+03:00', endsAt: '2032-02-29T08:30Z' };
const createPath = '/api/projects/1/meetings';
const statusPath = '/api/meetings/2/status';

function session(id) {
  const token = jwt.sign({}, secret, {
    algorithm: 'HS256', issuer: 'academicflow', audience: 'academicflow-web', subject: String(id), expiresIn: 60,
  });
  return `academicflow_session=${token}`;
}

let app;
let meetings;
beforeEach(() => {
  meetings = { list: jest.fn(), request: jest.fn(), updateStatus: jest.fn() };
  const User = { findByPk: async (id) => roles[id] ? { id, role: roles[id] } : null };
  app = createApp({ database: {}, localHttp: true, auth: { User, config: { secret, origins: new Set([origin]) } }, meetings });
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

test('keeps the list route read-only', async () => {
  await request(app).post('/api/meetings').set('Cookie', session(1)).expect(404);
  expect(meetings.request).not.toHaveBeenCalled();
  expect(meetings.updateStatus).not.toHaveBeenCalled();
});

const create = (path = createPath) => request(app).post(path).set('Cookie', session(1)).set('Origin', origin).set('Idempotency-Key', key);
const update = (path = statusPath) => request(app).patch(path).set('Cookie', session(2)).set('Origin', origin);

test('normalizes explicit offsets before passing a keyed request to the service', async () => {
  const startsAt = new Date('2032-02-29T07:30:00.100Z');
  const endsAt = new Date('2032-02-29T08:30:00.000Z');
  meetings.request.mockResolvedValue({ id: 2, projectId: 1, startsAt, endsAt, status: 'pending', requestKey: key });
  const response = await create().send(times).expect('Cache-Control', 'no-store').expect(201);
  expect(meetings.request).toHaveBeenCalledWith(expect.objectContaining({ id: 1, role: 'student' }), 1,
    { startsAt, endsAt, requestNote: null }, { requestKey: key });
  expect(response.body.data).toMatchObject({ id: 2, projectId: 1, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), status: 'pending' });
  expect(response.body.data).not.toHaveProperty('requestKey');
});

test('passes the authenticated actor and the status command to the service', async () => {
  meetings.updateStatus.mockResolvedValue({ id: 2, status: 'rejected', decisionNote: 'Uygun değil.' });
  const body = { action: 'reject', decisionNote: 'Uygun değil.' };
  const response = await update().send(body).expect(200);
  expect(meetings.updateStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 2, role: 'advisor' }), 2, body);
  expect(response.body.data).toMatchObject({ id: 2, status: 'rejected', decisionNote: body.decisionNote });
});

test('requires a session, a permitted route role and trusted Origin for writes', async () => {
  await request(app).post(createPath).set('Origin', origin).send(times).expect(401);
  await request(app).patch(statusPath).set('Origin', origin).send({ action: 'approve' }).expect(401);
  await create().set('Cookie', session(2)).send(times).expect(403);
  await update().set('Cookie', session(3)).send({ action: 'approve' }).expect(403);
  for (const call of [create().send(times), update().send({ action: 'approve' })]) {
    const response = await call.set('Origin', 'https://outside.example.test').expect(403);
    expect(response.body.error.code).toBe('INVALID_ORIGIN');
  }
  await request(app).post(createPath).set('Cookie', session(1)).set('Idempotency-Key', key).send(times).expect(403);
  expect(meetings.request).not.toHaveBeenCalled();
  expect(meetings.updateStatus).not.toHaveBeenCalled();
});

test('rejects missing or invalid request keys before reaching the service', async () => {
  const missing = await request(app).post(createPath).set('Cookie', session(1)).set('Origin', origin).send(times).expect(400);
  const malformed = await create().set('Idempotency-Key', 'bad-key').send(times).expect(400);
  const doubled = await create().set('Idempotency-Key', [key, 'b'.repeat(32)]).send(times).expect(400);
  for (const response of [missing, malformed, doubled]) expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(meetings.request).not.toHaveBeenCalled();
});

test.each([
  '2032-02-29', '2032-02-29T10:30', '2032-02-29T10:30:00-00:00', '2031-02-29T10:30:00Z',
  '2032-02-30T10:30:00Z', '2032-04-31T10:30:00Z', '2032-02-29T24:00Z', '2032-02-29T10:30:60Z',
  '2032-02-29T10:30:00.1234Z', '2032-02-29T10:30:00+24:00', '2032-02-29T10:30:00+03:60',
  '9999-12-31T23:00:00-03:00', '1000-01-01T00:00:00+01:00', 123, null,
])('rejects malformed meeting dates before reaching the service (%#)', async (startsAt) => {
  const response = await create().send({ ...times, startsAt }).expect(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(meetings.request).not.toHaveBeenCalled();
});

test('rejects invalid IDs, write query parameters, and extra creation fields', async () => {
  await create('/api/projects/0/meetings').send(times).expect(400);
  await update('/api/meetings/4294967296/status').send({ action: 'approve' }).expect(400);
  await create(`${createPath}?status=approved`).send(times).expect(400);
  await update(`${statusPath}?unexpected=1`).send({ action: 'approve' }).expect(400);
  await create().send({ ...times, studentId: 2 }).expect(400);
  await create().send({ ...times, requestKey: key }).expect(400);
  expect(meetings.request).not.toHaveBeenCalled();
  expect(meetings.updateStatus).not.toHaveBeenCalled();
});

test('uses standard JSON parser errors on both writing routes', async () => {
  for (const call of [create(), update()]) {
    const response = await call.type('json').send('{"action":').expect(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  }
  const oversized = await update().send({ action: 'complete', outcome: 'a'.repeat(65536) }).expect(413);
  expect(oversized.body.error.code).toBe('BODY_TOO_LARGE');
  expect(meetings.request).not.toHaveBeenCalled();
  expect(meetings.updateStatus).not.toHaveBeenCalled();
});
