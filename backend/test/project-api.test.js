const { randomBytes } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createApp } = require('../src/app');
const { HttpError } = require('../src/errors/http-error');

const origin = 'http://127.0.0.1:8080';
const secret = randomBytes(32).toString('hex');
const input = { advisorId: 2, title: 'Araştırma', description: 'Proje açıklaması', type: 'thesis' };
const endpoints = [
  ['get', '/advisors', 'listAdvisors'], ['get', '/students', 'listStudents'],
  ['get', '/projects', 'list'], ['post', '/projects', 'create'],
  ['get', '/projects/1', 'find'], ['patch', '/projects/1', 'edit'],
  ['delete', '/projects/1', 'remove'], ['patch', '/projects/1/tracking', 'updateTracking'],
];

function session(id) {
  const token = jwt.sign({}, secret, {
    algorithm: 'HS256', issuer: 'academicflow', audience: 'academicflow-web', subject: String(id), expiresIn: 60,
  });
  return `academicflow_session=${token}`;
}

let app;
let service;
beforeEach(() => {
  service = Object.fromEntries(endpoints.map(([, , handler]) => [handler, jest.fn()]));
  const User = { findByPk: async (id) => ({ id, role: id === 2 ? 'advisor' : 'student' }) };
  app = createApp({
    database: {}, localHttp: true, auth: { User, config: { secret, origins: new Set([origin]) } }, projects: service,
  });
});

const api = (method, path, id = 1) => request(app)[method](`/api${path}`).set('Cookie', session(id)).set('Origin', origin);

test.each(endpoints)('%s %s requires an authenticated session', async (method, path, handler) => {
  await request(app)[method](`/api${path}`).set('Origin', origin).expect(401);
  expect(service[handler]).not.toHaveBeenCalled();
});

test.each([
  ['get', '/advisors', 'listAdvisors', 2], ['get', '/students', 'listStudents', 1],
  ['post', '/projects', 'create', 2], ['patch', '/projects/1', 'edit', 2],
  ['delete', '/projects/1', 'remove', 2], ['patch', '/projects/1/tracking', 'updateTracking', 1],
])('%s %s rejects the wrong role', async (method, path, handler, id) => {
  await api(method, path, id).expect(403);
  expect(service[handler]).not.toHaveBeenCalled();
});

test('requires a trusted Origin for writing', async () => {
  await api('post', '/projects').set('Origin', 'https://outside.example.test').send(input).expect(403);
  await request(app).delete('/api/projects/1').set('Cookie', session(1)).expect(403);
  expect(service.create).not.toHaveBeenCalled();
  expect(service.remove).not.toHaveBeenCalled();
});

test('takes project ownership from the session and returns its location', async () => {
  service.create.mockResolvedValue({ id: 3, ...input, studentId: 1, status: 'pending', progress: 0 });
  const result = await api('post', '/projects').send(input).expect('Location', '/api/projects/3')
    .expect('Cache-Control', 'no-store').expect(201);
  expect(service.create).toHaveBeenCalledWith({ ...input, studentId: 1 });
  expect(result.body.data).toMatchObject({ id: 3, studentId: 1, progress: 0 });
});

test('passes a well-formed idempotency key without exposing it in the response', async () => {
  const key = randomBytes(16).toString('hex');
  service.create.mockResolvedValue({ id: 3 });
  await api('post', '/projects').set('Idempotency-Key', key).send(input)
    .expect('Location', '/api/projects/3').expect(201, { data: { id: 3 } });
  expect(service.create).toHaveBeenCalledWith({ ...input, studentId: 1, submissionKey: key });
});

test.each(['', 'a'.repeat(31), 'A'.repeat(32), `${'a'.repeat(32)}, ${'b'.repeat(32)}`])(
  'rejects malformed idempotency keys before creating a project (%#)', async (key) => {
    await api('post', '/projects').set('Idempotency-Key', key).send(input).expect(400);
    expect(service.create).not.toHaveBeenCalled();
  },
);

test.each([
  { ...input, studentId: 3 }, { ...input, status: 'active' }, { ...input, progress: 50 },
  { ...input, advisorId: '2' }, { ...input, title: '\t\u0085' }, { ...input, description: 'a'.repeat(5001) },
  { ...input, type: undefined }, { ...input, title: '\ud800' }, [input], {},
])('rejects invalid creation input (%#)', async (body) => {
  const result = await api('post', '/projects').send(body).expect(400);
  expect(result.body.error.code).toBe('VALIDATION_ERROR');
  expect(service.create).not.toHaveBeenCalled();
});

test.each(['0', '-1', '1.5', '1e3', '4294967296', '%00', '%EX'])('rejects invalid project ID %s', async (id) => {
  await api('get', `/projects/${id}`).expect(400);
  expect(service.find).not.toHaveBeenCalled();
});

test.each([
  '?page=0', '?page=4294967296', '?pageSize=51', '?pageSize=1.5', '?page=1&page=2', '?page[]=1',
  '?type=Thesis', '?status=invalid', '?studentId=99', '?q=a&q=b', `?q=${'a'.repeat(201)}`,
  '?q=%', '?q=%Q0', '?q=%C3', '?q=%ED%A0%80', '?q=%00', '?q=%0A', '?page=1&%70age=2', '??page=2',
])('rejects invalid list parameters %s', async (query) => {
  await api('get', `/projects${query}`).expect(400);
  expect(service.list).not.toHaveBeenCalled();
});

test('passes normalized filters, bounded pagination and the current role to the service', async () => {
  service.list.mockResolvedValue({ data: [], meta: { page: 2, pageSize: 50, total: 51 } });
  await api('get', '/projects?q=%20Arama%20&type=thesis&status=active&page=2&pageSize=50', 2)
    .expect(200, { data: [], meta: { page: 2, pageSize: 50, total: 51 } });
  expect(service.list).toHaveBeenCalledWith(expect.objectContaining({ id: 2, role: 'advisor' }), {
    q: 'Arama', type: 'thesis', status: 'active', page: 2, pageSize: 50,
  });
});

test.each([{}, { status: 'active' }, { title: 'Title', decisionNote: 'note' }, { action: 'resubmit' },
  { action: 'resubmit', title: 'Title', advisorId: 2 }])('rejects unauthorized or mixed student fields (%#)', async (body) => {
  await api('patch', '/projects/1').send(body).expect(400);
  expect(service.edit).not.toHaveBeenCalled();
});

test.each([
  { action: 'approve', expectedRevision: 1, progress: 25 },
  { action: 'reject', expectedRevision: 1 }, { action: 'reject', expectedRevision: 1, decisionNote: ' ' },
  { action: 'update_progress', progress: 100 }, { action: 'update_progress', progress: -1 },
  { action: 'update_progress', progress: 8.5 }, { action: 'update_progress', progress: '25' },
  { action: 'complete', advisorId: 2 }, { action: 'complete', progress: 100 }, { action: 'reset' },
])('rejects invalid tracking fields (%#)', async (body) => {
  await api('patch', '/projects/1/tracking', 2).send(body).expect(400);
  expect(service.updateTracking).not.toHaveBeenCalled();
});

test.each([
  ['get', '/advisors', 1], ['get', '/students', 2], ['post', '/projects', 1],
  ['get', '/projects/1', 1], ['patch', '/projects/1', 1], ['delete', '/projects/1', 1],
  ['patch', '/projects/1/tracking', 2],
])('%s %s rejects both unknown and malformed query parameters', async (method, path, id) => {
  await api(method, `${path}?unexpected=1`, id).expect(400);
  await api(method, `${path}?%FF=1`, id).expect(400);
  for (const handler of Object.values(service)) expect(handler).not.toHaveBeenCalled();
});

test('decodes Turkish search, encoded punctuation and plus for spaces', async () => {
  service.list.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 10, total: 0 } });
  await api('get', '/projects?q=%C3%96%C4%9Frenci+%2B+%25').expect(200);
  expect(service.list).toHaveBeenCalledWith(expect.anything(), {
    q: 'Öğrenci + %', type: undefined, status: undefined, page: 1, pageSize: 10,
  });
});

test.each([['{"x":', 'application/json', 400, 'UNEXPECTED_BODY'],
  ['{}', 'application/json', 400, 'UNEXPECTED_BODY'], ['content', 'text/plain', 400, 'UNEXPECTED_BODY'],
  ['a'.repeat(65537), 'application/octet-stream', 413, 'BODY_TOO_LARGE']])(
  'requires a bodyless DELETE (%#)', async (body, type, status, code) => {
    const result = await api('delete', '/projects/1').set('Content-Type', type).send(body).expect(status);
    expect(result.body.error.code).toBe(code);
    expect(service.remove).not.toHaveBeenCalled();
  },
);

test('rejects unsupported DELETE encoding with 415 even when the sent body exceeds 64 KiB', async () => {
  const body = gzipSync(randomBytes(70 * 1024));
  expect(body.length).toBeGreaterThan(65536);
  const result = await api('delete', '/projects/1').type('application/octet-stream')
    .set('Content-Encoding', 'gzip').send(body).expect(415);
  expect(result.body.error.code).toBe('UNSUPPORTED_BODY');
  expect(service.remove).not.toHaveBeenCalled();
});

test.each([undefined, null, '1', 0, -1, 1.5, 4294967296])('requires an integer revision for decisions (%#)', async (expectedRevision) => {
  for (const action of ['approve', 'reject']) {
    await api('patch', '/projects/1/tracking', 2).send({ action, expectedRevision, decisionNote: 'Gerekçe' }).expect(400);
  }
  expect(service.updateTracking).not.toHaveBeenCalled();
});

test.each(['\u200B\u200D', '\0\x01', '\u034F\u0301', '\u2800', '\u2060\uFEFF \t'])('rejects invisible text (%#)', async (blank) => {
  await api('patch', '/projects/1/tracking', 2).send({ action: 'reject', expectedRevision: 1, decisionNote: blank }).expect(400);
  await api('post', '/projects').send({ ...input, title: blank }).expect(400);
  await api('patch', '/projects/1').send({ description: blank }).expect(400);
  expect(service.updateTracking).not.toHaveBeenCalled();
  expect(service.create).not.toHaveBeenCalled();
  expect(service.edit).not.toHaveBeenCalled();
});

test('accepts meaningful Unicode and forwards the expected revision without exposing a revision write', async () => {
  const decisionNote = 'Ölçüm açık olmalı. العربية 👩‍💻';
  service.updateTracking.mockResolvedValue({ revision: 5, decisionNote });
  await api('patch', '/projects/1/tracking', 2).send({ action: 'reject', expectedRevision: 5, decisionNote })
    .expect(200, { data: { revision: 5, decisionNote } });
  expect(service.updateTracking).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), 1,
    { action: 'reject', expectedRevision: 5, decisionNote });
  await api('post', '/projects').send({ ...input, revision: 12 }).expect(400);
  await api('patch', '/projects/1').send({ revision: 12 }).expect(400);
  await api('patch', '/projects/1').send({ action: 'resubmit', advisorId: 2, revision: 12 }).expect(400);
  await api('patch', '/projects/1/tracking', 2).send({ action: 'approve', expectedRevision: 5, revision: 12 }).expect(400);
  await api('patch', '/projects/1/tracking', 2).send({ action: 'update_progress', progress: 10, expectedRevision: 5 }).expect(400);
  expect(service.updateTracking).toHaveBeenCalledTimes(1);
});

test('uses central JSON errors for invalid JSON and rejected async requests', async () => {
  await api('post', '/projects').type('json').send('{"title":').expect(400)
    .expect(({ body }) => expect(body.error.code).toBe('INVALID_JSON'));
  service.find.mockRejectedValue(new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.'));
  await api('get', '/projects/1').expect(404, { error: { code: 'PROJECT_NOT_FOUND', message: 'Proje bulunamadı.' } });
  await api('delete', '/projects/1').expect(204).expect('');
});
