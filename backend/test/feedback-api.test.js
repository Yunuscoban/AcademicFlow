const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createApp } = require('../src/app');
const { HttpError } = require('../src/errors/http-error');

const origin = 'http://127.0.0.1:8080';
const secret = randomBytes(32).toString('hex');
const roles = { 1: 'student', 2: 'advisor', 3: 'observer' };
const key = 'a'.repeat(32);
const path = '/api/projects/9/feedback';
const body = { body: ' Tez notu \u{1FAEA}\ne\u0301 ' };
const record = { id: 1, projectId: 9, advisorId: 2, ...body, createdAt: '2035-03-02T09:00:00.123Z' };

function session(id) {
  return 'academicflow_session=' + jwt.sign({}, secret, {
    algorithm: 'HS256', issuer: 'academicflow', audience: 'academicflow-web', subject: String(id), expiresIn: 60,
  });
}

let app;
let feedback;
beforeEach(() => {
  feedback = { list: jest.fn(), create: jest.fn() };
  const User = { findByPk: async (id) => roles[id] ? { id, role: roles[id] } : null };
  app = createApp({
    database: {}, localHttp: true, auth: { User, config: { secret, origins: new Set([origin]) } },
    projects: {}, feedback,
  });
});

const get = (id = 1, url = path) => request(app).get(url).set('Cookie', session(id));
const post = (url = path) => request(app).post(url).set('Cookie', session(2)).set('Origin', origin).set('Idempotency-Key', key);

test('lists feedback for both roles with stable pagination defaults and private caching', async () => {
  const payload = { data: [record], meta: { page: 1, pageSize: 10, total: 1 } };
  feedback.list.mockResolvedValue(payload);
  for (const id of [1, 2]) {
    await get(id).expect('Cache-Control', 'no-store').expect(200, payload);
    expect(feedback.list).toHaveBeenCalledWith(expect.objectContaining({ id, role: roles[id] }), 9, { page: 1, pageSize: 10 });
  }

  await get(2, path + '?page=02&pageSize=50').expect(200);
  expect(feedback.list).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'advisor' }), 9, { page: 2, pageSize: 50 });
});

test.each(['page=0', 'page=+2', 'page=2&%70age=3', 'page=%FF', 'pageSize=51', 'pageSize[]=2', 'q=metin', 'sort=asc'])(
  'rejects invalid list queries (%s)', async (query) => {
    const response = await get(1, path + '?' + query).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(feedback.list).not.toHaveBeenCalled();
  },
);

test.each(['0', '4294967296', '1e2', '-1'])('rejects invalid project ids on both verbs (%s)', async (id) => {
  const url = `/api/projects/${id}/feedback`;
  await get(1, url).expect(400);
  await post(url).send(body).expect(400);
  expect(feedback.list).not.toHaveBeenCalled();
  expect(feedback.create).not.toHaveBeenCalled();
});

test('requires current roles and a trusted Origin before writes', async () => {
  await request(app).get(path).expect('Cache-Control', 'no-store').expect(401);
  await request(app).post(path).send(body).expect(401);
  await get(3).expect(403);
  await post().set('Cookie', session(1)).send(body).expect(403);
  const denied = await post().set('Origin', 'https://example.test').send(body).expect(403);
  expect(denied.body.error.code).toBe('INVALID_ORIGIN');
  await request(app).post(path).set('Cookie', session(2)).set('Idempotency-Key', key).send(body).expect(403);
  expect(feedback.create).not.toHaveBeenCalled();
});

test('returns the created feedback and passes the authenticated advisor and exact contents to the service', async () => {
  feedback.create.mockResolvedValue(record);
  await post().send(body).expect('Cache-Control', 'no-store').expect(201, { data: record });
  expect(feedback.create).toHaveBeenCalledWith(expect.objectContaining({ id: 2, role: 'advisor' }), 9, body, { requestKey: key });
});

test.each([undefined, '', 'a'.repeat(31), 'A'.repeat(32), 'g'.repeat(32), [key, key]])(
  'requires exactly one lowercase hexadecimal key', async (header) => {
    const call = request(app).post(path).set('Cookie', session(2)).set('Origin', origin);
    if (header !== undefined) call.set('Idempotency-Key', header);
    await call.send(body).expect(400);
    expect(feedback.create).not.toHaveBeenCalled();
  },
);

test('rejects write queries, malformed JSON, unsupported compression, and oversized transport', async () => {
  const query = await post(path + '?page=1').send(body).expect(400);
  expect(query.body.error.code).toBe('VALIDATION_ERROR');
  const invalid = await post().set('Content-Type', 'application/json').send('{').expect(400);
  expect(invalid.body.error.code).toBe('INVALID_JSON');
  const compressed = await post().set('Content-Encoding', 'gzip').send(body).expect(415);
  expect(compressed.body.error.code).toBe('UNSUPPORTED_BODY');
  const oversized = await post().send({ body: 'x'.repeat(400 * 1024) }).expect(413);
  expect(oversized.body.error.code).toBe('BODY_TOO_LARGE');
  expect(feedback.create).not.toHaveBeenCalled();
});

test('rejects raw invalid UTF-8 before calling the service', async () => {
  const call = post().set('Content-Type', 'application/json');
  call.write(Buffer.concat([Buffer.from('{"body":"Metin '), Buffer.from([0xc3, 0x28]), Buffer.from('"}')]));
  const response = await call.expect(400);
  expect(response.body.error.code).toBe('INVALID_JSON');
  expect(feedback.create).not.toHaveBeenCalled();
});

test('propagates service errors and keeps the resource limited to reads and creation', async () => {
  feedback.create.mockRejectedValue(new HttpError(409, 'FEEDBACK_REQUEST_CONFLICT', 'İşlem anahtarı kullanılmış.'));
  feedback.list.mockRejectedValue(new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.'));
  expect((await post().send(body).expect(409)).body.error.code).toBe('FEEDBACK_REQUEST_CONFLICT');
  expect((await get().expect(404)).body.error.code).toBe('PROJECT_NOT_FOUND');
  await request(app).patch(path + '/1').set('Cookie', session(2)).send(body).expect(404);
  await request(app).delete(path + '/1').set('Cookie', session(2)).expect(404);
});
