const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

const origin = 'http://127.0.0.1:3000';
const schema = 'academicflow_auth_test';
const hour = 3600 * 1000;
const base = Date.now();
const at = (hours) => new Date(base + hours * hour);
const slot = (start, end = start + 1) => ({ startsAt: at(start).toISOString(), endsAt: at(end).toISOString() });
const newKey = () => randomBytes(16).toString('hex');

function send(method, path, { user, body, key } = {}) {
  const headers = { Origin: origin };
  if (user) headers.Cookie = user.cookie;
  if (key) headers['Idempotency-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${origin}/api${path}`, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
}

async function api(method, path, { status = 200, ...options } = {}) {
  const response = await send(method, path, options);
  const raw = await response.text();
  const result = raw ? JSON.parse(raw) : null;
  if (status !== null) assert.equal(response.status, status, `${method} ${path}: ${result?.error?.code ?? 'unexpected response'}`);
  return { status: response.status, result, headers: response.headers };
}

const requestPath = ({ id }) => `/projects/${id}/meetings`;
const statusPath = ({ id }) => `/meetings/${id}/status`;

async function create(user, project, body, options = {}) {
  const { result } = await api('POST', requestPath(project), { user, body, key: newKey(), status: 201, ...options });
  return result.data;
}

const step = (user, meeting, action, options = {}) => api('PATCH', statusPath(meeting), { user, body: { action }, ...options });
const list = async (user, project) => (await api('GET', `/meetings?projectId=${project.id}`, { user })).result;

test('meeting writes over HTTP on isolated MySQL', async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === schema
    && process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineMeeting } = require('./src/models/meeting');
  const database = createDatabase();
  try {
    const [[actual]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(actual.name, schema);
    const User = defineUser(database);
    const Project = defineProject(database, User);
    const Meeting = defineMeeting(database, Project);
    const password = randomBytes(24).toString('hex');
    const passwordHash = await require('bcrypt').hash(password, 12);

    async function account(name, role) {
      const email = `meeting-write-${name}@example.test`;
      const { id } = await User.create({ fullName: name, email, role, passwordHash });
      const login = await api('POST', '/auth/login', { body: { email, password } });
      const cookie = login.headers.getSetCookie()[0]?.split(';')[0];
      assert(cookie);
      return { id, cookie };
    }

    const student = await account('student', 'student');
    const otherStudent = await account('other-student', 'student');
    const advisor = await account('advisor', 'advisor');
    const otherAdvisor = await account('other-advisor', 'advisor');
    const project = (owner = student, assigned = advisor, status = 'active') => Project.create({
      studentId: owner.id, advisorId: assigned.id, status, title: 'Görüşme HTTP projesi', description: 'Araştırma planı', type: 'thesis',
    });

    await t.test('replays a committed request after its response body is discarded and serializes equal keys', async () => {
      const item = await project();
      const body = { ...slot(3), requestNote: 'Taslak incelemesi 📚' };
      const key = newKey();
      const initial = await send('POST', requestPath(item), { user: student, body, key });
      assert.equal(initial.status, 201);
      await initial.body.cancel();
      const committed = await Meeting.findOne({ where: { projectId: item.id, requestKey: key } });
      assert(committed);
      const repeated = await create(student, item, body, { key });
      assert.equal(repeated.id, committed.id);
      assert.equal(repeated.status, 'pending');
      assert.equal(repeated.startsAt, body.startsAt);
      assert.equal(repeated.requestNote, body.requestNote);
      assert.deepEqual(Object.keys(repeated).sort(), ['id', 'projectId', 'startsAt', 'endsAt', 'status', 'requestNote', 'decisionNote', 'outcome', 'createdAt', 'updatedAt'].sort());
      const changed = await api('POST', requestPath(item), { user: student, body: { ...body, requestNote: 'Başka içerik' }, key, status: 409 });
      assert.equal(changed.result.error.code, 'MEETING_REQUEST_CONFLICT');

      const concurrentKey = newKey();
      const [left, right] = await Promise.all([create(student, item, body, { key: concurrentKey }), create(student, item, body, { key: concurrentKey })]);
      assert.deepEqual(left, right);
      assert.notEqual(left.id, repeated.id);
      const { data, meta } = await list(student, item);
      assert.deepEqual(data.map(({ id }) => id), [left.id, repeated.id]);
      assert.equal(meta.total, 2);
      assert(data.every((meeting) => !Object.hasOwn(meeting, 'requestKey')));
      const anotherProject = await project();
      assert.notEqual((await create(student, anotherProject, body, { key })).id, repeated.id);
      await assert.rejects(Meeting.create({ projectId: item.id, startsAt: at(3), endsAt: at(4), requestKey: key }),
        { name: 'SequelizeUniqueConstraintError' });
    });

    await t.test('authorizes writes by role and project ownership and rejects malformed or past requests', async () => {
      const item = await project();
      const inactive = await project(student, advisor, 'pending');
      const meeting = await create(student, item, slot(6));
      await api('POST', requestPath(item), { user: advisor, body: slot(7), key: newKey(), status: 403 });
      await api('POST', requestPath(item), { user: otherStudent, body: slot(7), key: newKey(), status: 404 });
      await step(otherStudent, meeting, 'cancel', { status: 404 });
      await step(otherAdvisor, meeting, 'approve', { status: 404 });
      await step(student, meeting, 'approve', { status: 403 });
      const notActive = await api('POST', requestPath(inactive), { user: student, body: slot(7), key: newKey(), status: 409 });
      assert.equal(notActive.result.error.code, 'INVALID_PROJECT_STATE');
      const past = await api('POST', requestPath(item), { user: student, body: slot(-2), key: newKey(), status: 409 });
      assert.equal(past.result.error.code, 'MEETING_START_PASSED');
      for (const body of [slot(8, 8), { ...slot(8), startsAt: '2035-02-30T09:00:00+03:00' },
        { ...slot(8), endsAt: '2035-02-28T10:00' }, { ...slot(8), studentId: otherStudent.id }, { ...slot(8), requestNote: '\u200b' }]) {
        const invalid = await api('POST', requestPath(item), { user: student, body, key: newKey(), status: 400 });
        assert.equal(invalid.result.error.code, 'VALIDATION_ERROR');
      }
      assert.deepEqual((await list(student, item)).data.map(({ id, status }) => ({ id, status })), [{ id: meeting.id, status: 'pending' }]);
    });

    await t.test('applies state transitions, required notes and outcomes, and keeps replays safe after a project completes', async () => {
      const item = await project();
      const key = newKey();
      const body = slot(10);
      const waiting = await create(student, item, body, { key });
      const toReject = await create(student, item, slot(12));
      const toCancel = await create(student, item, slot(13));
      const past = await Meeting.create({ projectId: item.id, startsAt: at(-4), endsAt: at(-3), status: 'approved' });
      const missed = await Meeting.create({ projectId: item.id, startsAt: at(-2), endsAt: at(-1), status: 'approved' });
      for (const invalid of [{ action: ['approve'] }, { action: 'approve', status: 'completed' }, { action: 'approve', outcome: 'Başka eylem' }]) {
        await step(advisor, waiting, 'approve', { body: invalid, status: 400 });
      }
      await step(advisor, waiting, 'cancel', { body: { action: 'cancel', decisionNote: 'Görüşme yapılmadı.' }, status: 409 });
      await step(advisor, waiting, 'approve');
      const repeatApproval = await step(advisor, waiting, 'approve', { status: 409 });
      assert.equal(repeatApproval.result.error.code, 'INVALID_MEETING_STATE');
      await step(advisor, waiting, 'complete', { body: { action: 'complete', outcome: 'Erken sonuç' }, status: 409 });
      assert.equal((await step(student, waiting, 'cancel')).result.data.status, 'cancelled');
      assert.equal((await step(student, toCancel, 'cancel')).result.data.status, 'cancelled');

      await step(advisor, toReject, 'reject', { status: 400 });
      const rejection = { action: 'reject', decisionNote: 'Program uygun değil.' };
      assert.equal((await step(advisor, toReject, 'reject', { body: rejection })).result.data.decisionNote, rejection.decisionNote);
      await step(advisor, toReject, 'reject', { body: rejection, status: 409 });
      await step(student, missed, 'cancel', { status: 409 });
      await step(advisor, missed, 'cancel', { status: 400 });
      const noShow = { action: 'cancel', decisionNote: 'Görüşme yapılmadı.' };
      assert.equal((await step(advisor, missed, 'cancel', { body: noShow })).result.data.decisionNote, noShow.decisionNote);
      await step(advisor, past, 'complete', { status: 400 });
      const completed = { action: 'complete', outcome: 'Kaynaklar ve sonraki adımlar belirlendi.' };
      assert.equal((await step(advisor, past, 'complete', { body: completed })).result.data.outcome, completed.outcome);
      await step(advisor, past, 'complete', { body: completed, status: 409 });

      const tracking = await api('PATCH', `/projects/${item.id}/tracking`, { user: advisor, body: { action: 'complete' } });
      assert.equal(tracking.result.data.status, 'completed');
      const replay = await create(student, item, body, { key });
      assert.equal(replay.id, waiting.id);
      assert.equal(replay.status, 'cancelled');
      const records = await list(advisor, item);
      assert.equal(records.meta.total, 5);
      assert.deepEqual(records.data.map(({ status }) => status).sort(), ['cancelled', 'cancelled', 'cancelled', 'completed', 'rejected']);
    });

    for (const sharedRole of ['student', 'advisor']) {
      await t.test(`serializes parallel HTTP approvals sharing a ${sharedRole} and accepts an adjacent interval`, async () => {
        const otherOwner = sharedRole === 'student' ? student : otherStudent;
        const otherAssignee = sharedRole === 'advisor' ? advisor : otherAdvisor;
        const first = await project();
        const second = await project(otherOwner, otherAssignee);
        const start = sharedRole === 'student' ? 20 : 30;
        const [left, right] = await Promise.all([create(student, first, slot(start)), create(otherOwner, second, slot(start))]);
        const results = await Promise.all([step(advisor, left, 'approve', { status: null }), step(otherAssignee, right, 'approve', { status: null })]);
        assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
        assert.equal(results.find(({ status }) => status === 409).result.error.code, 'MEETING_TIME_CONFLICT');
        const conflict = await api('POST', requestPath(second), { user: otherOwner, body: slot(start), key: newKey(), status: 409 });
        assert.equal(conflict.result.error.code, 'MEETING_TIME_CONFLICT');
        const adjacent = await create(otherOwner, second, slot(start + 1));
        assert.equal((await step(otherAssignee, adjacent, 'approve')).result.data.status, 'approved');
        const rows = await Meeting.findAll({ where: { id: [left.id, right.id] }, attributes: ['status'] });
        assert.deepEqual(rows.map(({ status }) => status).sort(), ['approved', 'pending']);
      });
    }

    await t.test('preserves project completion, deletion and participant guards over HTTP', async () => {
      const item = await project();
      const meeting = await create(student, item, slot(40));
      const complete = (status) => api('PATCH', `/projects/${item.id}/tracking`, { user: advisor, body: { action: 'complete' }, status });
      assert.equal((await complete(409)).result.error.code, 'PROJECT_HAS_OPEN_MEETINGS');
      await step(advisor, meeting, 'approve');
      assert.equal((await complete(409)).result.error.code, 'PROJECT_HAS_OPEN_MEETINGS');
      await step(student, meeting, 'cancel');
      assert.equal((await complete(200)).result.data.progress, 100);

      const withHistory = await project(student, advisor, 'pending');
      await Meeting.create({ projectId: withHistory.id, startsAt: at(-2), endsAt: at(-1), status: 'cancelled' });
      const path = `/projects/${withHistory.id}`;
      const deletion = await api('DELETE', path, { user: student, status: 409 });
      const change = await api('PATCH', path, { user: student, body: { advisorId: otherAdvisor.id }, status: 409 });
      assert.equal(deletion.result.error.code, 'PROJECT_HAS_MEETINGS');
      assert.equal(change.result.error.code, 'PROJECT_HAS_MEETINGS');
      assert.equal((await list(advisor, withHistory)).meta.total, 1);
    });

    await t.test('refuses to undo a populated request-key migration and preserves meeting records', async () => {
      const read = (sql) => database.query(sql).then(([rows]) => rows);
      const rows = await read('SELECT * FROM meetings ORDER BY id');
      const metadata = await read('SELECT name FROM SequelizeMeta ORDER BY name');
      assert(rows.some(({ request_key }) => request_key));
      const rollback = spawnSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'),
        'db:migrate:undo', '--env', 'runtime', '--name', '20261210000100-add-meeting-request-key.js'], { encoding: 'utf8' });
      assert.equal(rollback.status, 1);
      assert.match(rollback.stderr, /Cannot remove recorded meeting request keys/);
      assert.deepEqual(await read('SELECT * FROM meetings ORDER BY id'), rows);
      assert.deepEqual(await read('SELECT name FROM SequelizeMeta ORDER BY name'), metadata);
    });
  } finally {
    await database.close();
  }
});
