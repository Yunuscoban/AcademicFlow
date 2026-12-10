const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

const origin = 'http://127.0.0.1:3000';
const schema = 'academicflow_auth_test';
const migration = '20261211000100-add-feedback-request-key.js';
const newKey = () => randomBytes(16).toString('hex');
const path = ({ id }) => `/projects/${id}/feedback`;
const note = { body: 'Ölçümler \u{1FAEA}\ne\u0301 ve العربية' };

function send(method, path, { user, body, raw, key, requestOrigin = origin, contentType = 'application/json' } = {}) {
  const headers = { Origin: requestOrigin };
  if (user) headers.Cookie = user.cookie;
  if (key !== undefined) headers['Idempotency-Key'] = key;
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = contentType;
  return fetch(`${origin}/api${path}`, {
    method, headers, body: raw ?? JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
}

async function api(method, path, { status = 200, ...options } = {}) {
  const response = await send(method, path, options);
  const raw = await response.text();
  const result = raw ? JSON.parse(raw) : null;
  if (status !== null) assert.equal(response.status, status, `${method} ${path}: ${result?.error?.code ?? 'unexpected response'}`);
  return { status: response.status, result, headers: response.headers };
}

test('feedback writes and reads over HTTP on isolated MySQL', { timeout: 30000 }, async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === schema &&
    process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineFeedback } = require('./src/models/feedback');
  const database = createDatabase();

  try {
    const [[actual]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(actual.name, schema);
    const User = defineUser(database);
    const Project = defineProject(database, User);
    const Feedback = defineFeedback(database, Project, User);
    const password = randomBytes(24).toString('hex');
    const passwordHash = await require('bcrypt').hash(password, 12);

    async function account(name, role) {
      const email = `feedback-api-${name}@example.test`;
      const { id } = await User.create({ fullName: name, email, role, passwordHash });
      const login = await api('POST', '/auth/login', { body: { email, password } });
      const cookie = login.headers.getSetCookie()[0]?.split(';')[0];
      assert(cookie);
      return { id, cookie };
    }

    const student = await account('student', 'student');
    const advisor = await account('advisor', 'advisor');
    const otherStudent = await account('other-student', 'student');
    const otherAdvisor = await account('other-advisor', 'advisor');
    const project = (status = 'active', owner = student, assigned = advisor) => Project.create({
      studentId: owner.id, advisorId: assigned.id, status, title: 'Geri bildirim HTTP projesi',
      description: 'Araştırma planı', type: 'thesis',
    });
    const create = (item, options = {}) => api('POST', path(item), { user: advisor, key: newKey(), body: note, status: 201, ...options });
    const list = async (item, user = student, query = '') => (await api('GET', path(item) + query, { user })).result;
    const complete = (item, status = 200) => api('PATCH', `/projects/${item.id}/tracking`, { user: advisor, body: { action: 'complete' }, status });
    const ids = ({ data }) => data.map(({ id }) => id);

    await t.test('writes attributed feedback and only allows project participants to read it', async () => {
      const item = await project();
      const response = await create(item);
      const saved = response.result.data;
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(Object.keys(saved).sort(), ['advisorId', 'body', 'createdAt', 'id', 'projectId']);
      assert.equal(saved.advisorId, advisor.id);
      assert.equal(saved.projectId, item.id);
      assert.equal(saved.body, note.body);
      assert.equal(new Date(saved.createdAt).toISOString(), saved.createdAt);

      for (const user of [student, advisor]) assert.deepEqual(await list(item, user), {
        data: [saved], meta: { page: 1, pageSize: 10, total: 1 },
      });
      for (const user of [otherStudent, otherAdvisor]) {
        const inaccessible = await api('GET', path(item), { user, status: 404 });
        assert.equal(inaccessible.result.error.code, 'PROJECT_NOT_FOUND');
      }
      await api('GET', path(item), { status: 401 });
      await api('POST', path(item), { body: note, key: newKey(), status: 401 });
      await create(item, { user: student, status: 403 });
      await create(item, { user: otherAdvisor, status: 404 });
      assert.equal((await create(item, { requestOrigin: 'https://outside.example.test', status: 403 })).result.error.code, 'INVALID_ORIGIN');
    });

    await t.test('requires active projects for new writes and keeps completed history and replays available', async () => {
      for (const status of ['pending', 'rejected']) {
        const inactive = await project(status);
        assert.equal((await create(inactive, { status: 409 })).result.error.code, 'INVALID_PROJECT_STATE');
        assert.deepEqual((await list(inactive)).data, []);
      }

      const item = await project();
      const key = newKey();
      const { result: { data: saved } } = await create(item, { key });
      assert.equal((await complete(item)).result.data.status, 'completed');
      assert.deepEqual((await create(item, { key })).result.data, saved);
      assert.equal((await create(item, { key, body: { body: note.body + ' ' }, status: 409 })).result.error.code, 'FEEDBACK_REQUEST_CONFLICT');
      assert.equal((await create(item, { status: 409 })).result.error.code, 'INVALID_PROJECT_STATE');
      assert.deepEqual((await list(item, advisor)).data, [saved]);
      assert.deepEqual((await list(item)).data, [saved]);
    });

    await t.test('protects decoded UTF-8 size independently of JSON transport size and rejects invalid content', async () => {
      const item = await project();
      assert.equal((await create(item, { body: null, status: 400 })).result.error.code, 'INVALID_JSON');
      for (const body of [{}, [], { body: '' }, { body: '\u200b\u2800\0' }, { body: '\ud800' },
        { body: '😀'.repeat(16384) }, { body: 'Metin', advisorId: otherAdvisor.id }]) {
        assert.equal((await create(item, { body, status: 400 })).result.error.code, 'VALIDATION_ERROR');
      }
      await create(item, { key: undefined, status: 400 });
      await create(item, { key: 'B'.repeat(32), status: 400 });
      const maximum = '😀'.repeat(16383) + 'abc';
      const { result: { data: encoded } } = await create(item, { body: { body: maximum } });
      assert.equal(encoded.body, maximum);
      const expanded = '{"body":"' + '\\u0061'.repeat(65535) + '"}';
      const { result: { data: escaped } } = await create(item, { raw: expanded });
      assert.equal(escaped.body, 'a'.repeat(65535));
      assert.equal((await list(item)).meta.total, 2);
    });

    await t.test('rejects malformed UTF-8 before storing or consuming the request key', async () => {
      const item = await project();
      const key = newKey();
      const rawJson = (bytes) => Buffer.concat([Buffer.from('{"body":"Metin '), Buffer.from(bytes), Buffer.from('"}')]);
      for (const bytes of [[0xc3, 0x28], [0x80], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80]]) {
        const rejected = await create(item, {
          key, raw: rawJson(bytes), contentType: 'application/json; charset=UTF-8', status: 400,
        });
        assert.equal(rejected.result.error.code, 'INVALID_JSON');
      }
      const unsupported = await create(item, {
        key, raw: Buffer.from(JSON.stringify(note), 'utf16le'), contentType: 'application/json; charset=utf-16le', status: 415,
      });
      assert.equal(unsupported.result.error.code, 'UNSUPPORTED_BODY');
      assert.equal((await list(item)).meta.total, 0);
      assert.equal(await Feedback.count({ where: { projectId: item.id } }), 0);

      const valid = { body: 'Ölçümler \u{1FAEA}, e\u0301, العربية, 繁體中文 ve gerçek \uFFFD' };
      const { result: { data: saved } } = await create(item, {
        key, raw: Buffer.from(JSON.stringify(valid), 'utf8'),
      });
      assert.equal(saved.body, valid.body);
      assert.deepEqual((await create(item, { key, body: valid })).result.data, saved);
      assert.equal((await create(item, { key, raw: rawJson([0xf0, 0x9f]), status: 400 })).result.error.code, 'INVALID_JSON');
      assert.deepEqual((await list(item)).data, [saved]);
    });

    await t.test('replays after response loss and serializes concurrent equal or conflicting keys', async () => {
      const item = await project();
      const key = newKey();
      const initial = await send('POST', path(item), { user: advisor, body: note, key });
      assert.equal(initial.status, 201);
      await initial.body.cancel();
      const stored = await Feedback.findOne({ where: { projectId: item.id, requestKey: key } });
      assert(stored);
      const repeated = (await create(item, { key })).result.data;
      assert.equal(repeated.id, stored.id);
      assert.deepEqual(ids(await list(item)), [stored.id]);

      const sameKey = newKey();
      const equal = await Promise.all([create(item, { key: sameKey }), create(item, { key: sameKey })]);
      assert.deepEqual(equal[0].result, equal[1].result);
      assert.notEqual(equal[0].result.data.id, stored.id);
      const competingKey = newKey();
      const competing = await Promise.all([
        create(item, { key: competingKey, status: null }),
        create(item, { key: competingKey, body: { body: note.body + ' ' }, status: null }),
      ]);
      assert.deepEqual(competing.map(({ status }) => status).sort(), [201, 409]);
      assert.equal(competing.find(({ status }) => status === 409).result.error.code, 'FEEDBACK_REQUEST_CONFLICT');
      assert.equal(await Feedback.count({ where: { projectId: item.id, requestKey: competingKey } }), 1);
      assert.equal((await list(item)).meta.total, 3);

      const another = await project('active', otherStudent, otherAdvisor);
      assert.notEqual((await create(another, { key, user: otherAdvisor })).result.data.id, stored.id);
      await create(item, { key, user: otherAdvisor, status: 404 });
      await assert.rejects(Feedback.create({ projectId: item.id, advisorId: advisor.id, requestKey: key, body: note.body }),
        { name: 'SequelizeUniqueConstraintError' });
    });

    await t.test('returns stable chronological pages with project-scoped totals', async () => {
      const item = await project();
      const earlier = new Date('2035-03-02T09:00:00.123Z');
      const later = new Date('2035-03-02T09:00:00.124Z');
      await Feedback.bulkCreate(Array.from({ length: 12 }, (_, index) => ({
        projectId: item.id, advisorId: advisor.id, body: `Not ${index}`, createdAt: earlier,
      })));
      await Feedback.create({ projectId: item.id, advisorId: advisor.id, body: 'Daha yeni', createdAt: later });
      const secondProject = await project();
      await create(secondProject);
      const expected = await Feedback.findAll({ attributes: ['id'], where: { projectId: item.id }, order: [['createdAt', 'DESC'], ['id', 'DESC']] });
      const first = await list(item);
      const second = await list(item, advisor, '?page=2');
      assert.deepEqual(first.meta, { page: 1, pageSize: 10, total: 13 });
      assert.deepEqual(second.meta, { page: 2, pageSize: 10, total: 13 });
      assert.equal(first.data[0].createdAt, later.toISOString());
      assert.deepEqual([...ids(first), ...ids(second)], expected.map(({ id }) => id));
      assert(first.data.slice(1).every((entry, index) => index === 0 || first.data[index].id > entry.id));
      assert.deepEqual(await list(item, student, '?page=40&pageSize=50'), {
        data: [], meta: { page: 40, pageSize: 50, total: 13 },
      });
      await api('GET', path(item) + '?pageSize=51', { user: student, status: 400 });
      await api('GET', path(item) + '?page=1&page=2', { user: student, status: 400 });
    });

    await t.test('keeps feedback consistent during completion and meeting lifecycle changes', async () => {
      const item = await project();
      const key = newKey();
      const [written, finished] = await Promise.all([create(item, { key, status: null }), complete(item)]);
      assert.equal(finished.result.data.status, 'completed');
      if (written.status === 201) {
        assert.deepEqual((await create(item, { key })).result.data, written.result.data);
        assert.equal((await list(item)).meta.total, 1);
      } else {
        assert.equal(written.status, 409);
        assert.equal(written.result.error.code, 'INVALID_PROJECT_STATE');
        assert.equal((await list(item)).meta.total, 0);
      }

      const withMeeting = await project();
      const start = Date.now() + 3600000;
      const [feedback, meeting] = await Promise.all([
        create(withMeeting), api('POST', `/projects/${withMeeting.id}/meetings`, {
          user: student, key: newKey(), status: 201,
          body: { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 3600000).toISOString() },
        }),
      ]);
      assert.equal((await complete(withMeeting, 409)).result.error.code, 'PROJECT_HAS_OPEN_MEETINGS');
      await api('PATCH', `/meetings/${meeting.result.data.id}/status`, { user: student, body: { action: 'cancel' } });
      assert.equal((await complete(withMeeting)).result.data.status, 'completed');
      assert.deepEqual((await list(withMeeting)).data, [feedback.result.data]);
    });

    await t.test('adopts matching request-key DDL after interruption and protects keyed rows from rollback', async () => {
      const snapshot = async () => {
        const [rows] = await database.query('SELECT * FROM feedback ORDER BY id');
        const [metadata] = await database.query('SELECT name FROM SequelizeMeta ORDER BY name');
        const [definition] = await database.query('SHOW CREATE TABLE feedback');
        return { rows, metadata, definition };
      };
      const before = await snapshot();
      assert(before.rows.some(({ request_key }) => request_key) && before.metadata.some(({ name }) => name === migration));
      const cli = require.resolve('sequelize-cli/lib/sequelize');
      const migrate = (...args) => spawnSync(process.execPath, [cli, ...args, '--env', 'runtime'], { encoding: 'utf8' });
      await database.query('DELETE FROM SequelizeMeta WHERE name = $migration', { bind: { migration } });
      await database.query('ALTER TABLE feedback ALTER INDEX feedback_project_request_key_unique INVISIBLE');
      const drift = await snapshot();
      const failure = migrate('db:migrate', '--to', migration);
      assert.notEqual(failure.status, 0);
      assert.match(failure.stderr, /Incompatible feedback request key schema/);
      assert.deepEqual(await snapshot(), drift);
      await database.query('ALTER TABLE feedback ALTER INDEX feedback_project_request_key_unique VISIBLE');

      const recovered = migrate('db:migrate', '--to', migration);
      assert.equal(recovered.status, 0, recovered.stderr || recovered.stdout);
      assert.deepEqual(await snapshot(), before);
      const rolledBack = migrate('db:migrate:undo', '--name', migration);
      assert.notEqual(rolledBack.status, 0);
      assert.match(rolledBack.stderr, /Cannot remove recorded feedback request keys/);
      assert.deepEqual(await snapshot(), before);
    });
  } finally {
    await database.close();
  }
});
