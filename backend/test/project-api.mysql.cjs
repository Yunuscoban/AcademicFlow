const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { request } = require('node:http');
const { test } = require('node:test');
const { gzipSync } = require('node:zlib');

const origin = 'http://127.0.0.1:3000';
const schema = 'academicflow_auth_test';
const title = 'Proje teklifi';

async function api(method, path, { user, body, key, status = 200 } = {}) {
  const headers = { Origin: origin };
  if (user) headers.Cookie = user.cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const response = await fetch(`${origin}/api${path}`, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (status !== null) assert.equal(response.status, status, `${method} ${path}: ${json?.error?.code ?? 'unexpected response'}`);
  return { status: response.status, headers: response.headers, json };
}

async function create(student, advisor, fields) {
  const { json, headers } = await api('POST', '/projects', {
    user: student, status: 201,
    body: { advisorId: advisor.id, title, description: 'Araştırma planı', type: 'thesis', ...fields },
  });
  assert.equal(headers.get('Location'), `/api/projects/${json.data.id}`);
  return json.data;
}

const projectPath = (project) => `/projects/${project.id}`;
const track = (user, project, body, status = 200) => api('PATCH', `${projectPath(project)}/tracking`, { user, body, status });
const decide = (user, project, body, status = 200) => track(user, project, { expectedRevision: project.revision, ...body }, status);

function chunkedDelete(user, path, chunks) {
  return new Promise((resolve, reject) => {
    const req = request(`${origin}/api${path}`, {
      method: 'DELETE',
      headers: { Origin: origin, Cookie: user.cookie, 'Transfer-Encoding': 'chunked' },
      signal: AbortSignal.timeout(8000),
    }, (res) => {
      const buffers = [];
      res.on('data', (chunk) => buffers.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const text = Buffer.concat(buffers).toString('utf8');
        resolve({ status: res.statusCode, text });
      });
    });
    req.on('error', reject);
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

test('project HTTP API on isolated MySQL', async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === schema
    && process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user');
  const bcrypt = require('bcrypt');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const database = createDatabase();
  try {
    const [[actual]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(actual.name, schema);
    const User = defineUser(database);
    const password = randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(password, 12);

    async function account(name, role) {
      const email = `api-${name}@example.test`;
      const { id, fullName } = await User.create({ fullName: name, email, role, passwordHash });
      const { headers } = await api('POST', '/auth/login', { body: { email, password } });
      const cookie = headers.getSetCookie()[0]?.split(';')[0];
      assert(Boolean(cookie));
      return { id, fullName, role, cookie };
    }

    const student = await account('student', 'student');
    const outsider = await account('other-student', 'student');
    const advisor = await account('advisor', 'advisor');
    const otherAdvisor = await account('other-advisor', 'advisor');

    await t.test('creates safely, rejects spoofing and enforces role and resource scope', async () => {
      const project = await create(student, advisor);
      assert.equal(project.status, 'pending');
      assert.equal(project.progress, 0);
      assert.equal(project.revision, 1);
      assert.equal(project.decisionNote, null);
      assert.equal(project.studentId, student.id);
      assert.deepEqual(project.student, { id: student.id, fullName: student.fullName, role: 'student' });
      assert.deepEqual(project.advisor, { id: advisor.id, fullName: advisor.fullName, role: 'advisor' });
      assert.deepEqual(Object.keys(project).sort(), [
        'id', 'studentId', 'advisorId', 'title', 'description', 'type', 'status', 'progress',
        'decisionNote', 'revision', 'createdAt', 'updatedAt', 'student', 'advisor',
      ].sort());
      const body = { advisorId: advisor.id, title, description: title, type: 'thesis' };
      for (const badAdvisor of [student.id, outsider.id, 4294967295]) {
        const invalid = await api('POST', '/projects', { user: student, body: { ...body, advisorId: badAdvisor }, status: 400 });
        assert.equal(invalid.json.error.code, 'INVALID_PROJECT_PARTICIPANTS');
      }
      await api('POST', '/projects', { user: student, body: { ...body, studentId: outsider.id }, status: 400 });
      await api('POST', '/projects', { user: advisor, body, status: 403 });
      await api('GET', projectPath(project), { status: 401 });
      const missing = await api('GET', '/projects/4294967295', { user: student, status: 404 });
      for (const user of [outsider, otherAdvisor]) {
        const hidden = await api('GET', projectPath(project), { user, status: 404 });
        assert.deepEqual(hidden.json, missing.json);
      }
      await api('PATCH', projectPath(project), { user: outsider, body: { title: 'Forbidden' }, status: 404 });
      await api('DELETE', projectPath(project), { user: outsider, status: 404 });
      await decide(otherAdvisor, project, { action: 'approve' }, 404);
      await decide(student, project, { action: 'approve' }, 403);
      await api('PATCH', projectPath(project), { user: student, body: { progress: 30 }, status: 400 });
      await api('PATCH', projectPath(project), { user: student, body: { advisorId: student.id }, status: 400 });
      assert.equal((await api('GET', projectPath(project), { user: advisor })).json.data.title, title);
    });

    await t.test('limits both directories and returns each assigned student once', async () => {
      const advisors = (await api('GET', '/advisors', { user: student })).json.data;
      assert(advisors.some(({ id }) => id === advisor.id));
      assert(!advisors.some(({ id }) => id === outsider.id));
      for (const item of advisors) assert.deepEqual(Object.keys(item).sort(), ['fullName', 'id']);
      await api('GET', '/advisors', { user: advisor, status: 403 });
      await api('GET', '/students', { user: student, status: 403 });
      const active = await create(student, advisor);
      const completed = await create(student, advisor);
      const completedStudent = await account('completed-student', 'student');
      const completedOnly = await create(completedStudent, advisor);
      const rejected = await create(outsider, advisor);
      await create(outsider, advisor);
      const unrelated = await create(outsider, otherAdvisor);
      for (const project of [active, completed, completedOnly]) await decide(advisor, project, { action: 'approve' });
      for (const project of [completed, completedOnly]) await track(advisor, project, { action: 'complete' });
      await decide(advisor, rejected, { action: 'reject', decisionNote: 'Kapsamı yenileyiniz.' });
      await decide(otherAdvisor, unrelated, { action: 'approve' });
      assert.deepEqual((await api('GET', '/students', { user: advisor })).json.data, [
        { id: completedStudent.id, fullName: completedStudent.fullName },
        { id: student.id, fullName: student.fullName },
      ]);
    });

    await t.test('enforces edits, resubmission, decision notes, tracking states and deletion', async () => {
      const project = await create(student, advisor);
      const path = projectPath(project);
      await track(advisor, project, { action: 'complete' }, 409);
      const pendingEdit = await api('PATCH', path, { user: student, body: { advisorId: otherAdvisor.id, title: 'Yeni başlık' } });
      assert.equal(pendingEdit.json.data.advisor.id, otherAdvisor.id);
      assert.equal(pendingEdit.json.data.revision, project.revision + 1);
      await decide(advisor, project, { action: 'reject', decisionNote: 'Not' }, 404);
      const rejection = await decide(otherAdvisor, pendingEdit.json.data, { action: 'reject', decisionNote: 'Revizyon isteği' });
      assert.equal(rejection.json.data.status, 'rejected');
      assert.equal(rejection.json.data.decisionNote, 'Revizyon isteği');
      await decide(otherAdvisor, rejection.json.data, { action: 'approve' }, 409);
      await api('PATCH', path, { user: student, body: { advisorId: advisor.id }, status: 409 });
      await api('PATCH', path, { user: student, body: { action: 'resubmit', advisorId: student.id }, status: 400 });
      const edited = await api('PATCH', path, { user: student, body: { description: 'Güncel kapsam' } });
      assert.equal(edited.json.data.status, 'rejected');
      assert.equal(edited.json.data.decisionNote, 'Revizyon isteği');
      assert.equal(edited.json.data.revision, rejection.json.data.revision + 1);
      const resubmission = await api('PATCH', path, { user: student, body: { action: 'resubmit', advisorId: advisor.id } });
      assert.equal(resubmission.json.data.status, 'pending');
      assert.equal(resubmission.json.data.decisionNote, null);
      assert.equal(resubmission.json.data.progress, 0);
      assert.equal(resubmission.json.data.advisorId, advisor.id);
      assert.equal(resubmission.json.data.revision, edited.json.data.revision + 1);
      await api('PATCH', path, { user: student, body: { action: 'resubmit', advisorId: advisor.id }, status: 409 });
      const approval = await decide(advisor, resubmission.json.data, { action: 'approve', decisionNote: 'Onay notu' });
      assert.equal(approval.json.data.status, 'active');
      assert.equal(approval.json.data.decisionNote, 'Onay notu');
      await api('DELETE', path, { user: student, status: 409 });
      await api('PATCH', path, { user: student, body: { title }, status: 409 });
      for (const progress of [10.5, 100]) await track(advisor, project, { action: 'update_progress', progress }, 400);
      const tracking = await track(advisor, project, { action: 'update_progress', progress: 99 });
      assert.equal(tracking.json.data.progress, 99);
      const completion = await track(advisor, project, { action: 'complete' });
      assert.equal(completion.json.data.status, 'completed');
      assert.equal(completion.json.data.progress, 100);
      await track(advisor, project, { action: 'update_progress', progress: 5 }, 409);
      await api('DELETE', path, { user: student, status: 409 });
      for (const rejected of [false, true]) {
        const removable = await create(student, advisor);
        if (rejected) await decide(advisor, removable, { action: 'reject', decisionNote: 'Kapsam' });
        assert.equal((await api('DELETE', projectPath(removable), { user: student, status: 204 })).json, null);
        await api('GET', projectPath(removable), { user: student, status: 404 });
      }
    });

    await t.test('combines filters, applies scope to totals and breaks date ties by ID', async () => {
      const first = await create(student, advisor, { title: 'Scope Needle %_ First' });
      const second = await create(student, advisor, { title: 'Scope Needle %_ Second' });
      const third = await create(student, advisor, { title: 'Scope Needle %_ Third' });
      const crossScope = await create(outsider, otherAdvisor, { title: 'Scope Needle %_ Hidden' });
      await create(student, advisor, { title: 'Scope Needle %_ Pending' });
      const otherType = await create(student, advisor, { title: 'Scope Needle %_ Different', type: 'graduation_project' });
      const wildcard = await create(student, advisor, { title: 'Scope Needle XX Decoy' });
      for (const project of [first, second, third, otherType, wildcard]) await decide(advisor, project, { action: 'approve' });
      await decide(otherAdvisor, crossScope, { action: 'approve' });
      await database.query('UPDATE projects SET created_at = $createdAt WHERE id IN ($second, $third)', {
        bind: { createdAt: '2025-01-02 00:00:00', second: second.id, third: third.id },
      });
      await database.query('UPDATE projects SET created_at = $createdAt WHERE id = $id', {
        bind: { createdAt: '2025-01-01 00:00:00', id: first.id },
      });
      const query = '/projects?type=thesis&status=active&q=' + encodeURIComponent('scope needle %_');
      for (const user of [student, advisor]) {
        const defaultPage = (await api('GET', query, { user })).json;
        assert.deepEqual(defaultPage.meta, { page: 1, pageSize: 10, total: 3 });
        assert.deepEqual(defaultPage.data.map(({ id }) => id), [third.id, second.id, first.id]);
        const secondPage = (await api('GET', `${query}&page=2&pageSize=2`, { user })).json;
        assert.deepEqual(secondPage.meta, { page: 2, pageSize: 2, total: 3 });
        assert.deepEqual(secondPage.data.map(({ id }) => id), [first.id]);
        const empty = (await api('GET', `${query}&page=3&pageSize=2`, { user })).json;
        assert.deepEqual(empty, { data: [], meta: { page: 3, pageSize: 2, total: 3 } });
      }
      const punctuation = "Lab 'quote' \\ 100%_done";
      const literal = await create(student, advisor, { title: punctuation });
      const result = (await api('GET', '/projects?q=' + encodeURIComponent(punctuation), { user: advisor })).json;
      assert.deepEqual(result.data.map(({ id }) => id), [literal.id]);
      await api('GET', '/projects?pageSize=51', { user: advisor, status: 400 });
    });

    await t.test('rejects DELETE payloads under both HTTP framing modes without changing the row', async () => {
      const project = await create(student, advisor);
      const path = projectPath(project);
      const before = (await api('GET', path, { user: advisor })).json.data;
      const badJson = await fetch(`${origin}/api${path}`, {
        method: 'DELETE', headers: { Origin: origin, Cookie: student.cookie, 'Content-Type': 'application/json' },
        body: '{"unterminated":', signal: AbortSignal.timeout(8000),
      });
      assert.equal(badJson.status, 400);
      assert.equal((await badJson.json()).error.code, 'UNEXPECTED_BODY');
      await api('DELETE', path, { user: student, body: {}, status: 400 });
      const large = await api('DELETE', path, { user: student, body: 'x'.repeat(65537), status: 413 });
      assert.equal(large.json.error.code, 'BODY_TOO_LARGE');

      const smallChunks = await chunkedDelete(student, path, ['one', 'two']);
      assert.equal(smallChunks.status, 400);
      assert.equal(JSON.parse(smallChunks.text).error.code, 'UNEXPECTED_BODY');
      const largeChunks = await chunkedDelete(student, path, [Buffer.alloc(32768, 'a'), Buffer.alloc(32769, 'b')]);
      assert.equal(largeChunks.status, 413);
      assert.equal(JSON.parse(largeChunks.text).error.code, 'BODY_TOO_LARGE');
      assert.deepEqual((await api('GET', path, { user: advisor })).json.data, before);

      assert.deepEqual(await chunkedDelete(student, path, []), { status: 204, text: '' });
      await api('GET', path, { user: student, status: 404 });
    });

    await t.test('rejects encoded DELETE bodies before checking size and leaves the project intact', async () => {
      const project = await create(student, advisor);
      const path = projectPath(project);
      const before = (await api('GET', path, { user: advisor })).json.data;
      const large = gzipSync(randomBytes(70 * 1024));
      assert(large.length > 64 * 1024);
      for (const [encoding, body] of [
        ['gzip', gzipSync('{}')], ['gzip', large], ['unknown', Buffer.from('{}')],
      ]) {
        const response = await fetch(`${origin}/api${path}`, {
          method: 'DELETE', body,
          headers: { Origin: origin, Cookie: student.cookie, 'Content-Encoding': encoding },
          signal: AbortSignal.timeout(8000),
        });
        assert.equal(response.status, 415);
        assert.equal((await response.json()).error.code, 'UNSUPPORTED_BODY');
        assert.deepEqual((await api('GET', path, { user: advisor })).json.data, before);
      }
      await api('DELETE', path, { user: student, status: 204 });
    });

    await t.test('rejects stale decisions after editing and after resubmission to the same advisor', async () => {
      const project = await create(student, advisor);
      const path = projectPath(project);
      const viewed = (await api('GET', path, { user: advisor })).json.data;
      const edited = (await api('PATCH', path, { user: student, body: { title: 'Güncel başlık' } })).json.data;
      assert.equal(edited.revision, viewed.revision + 1);
      const unchanged = (await api('PATCH', path, { user: student, body: { title: edited.title } })).json.data;
      assert.equal(unchanged.revision, edited.revision);
      await track(advisor, project, { action: 'approve' }, 400);
      await track(advisor, project, { action: 'reject', expectedRevision: '2', decisionNote: 'Gerekçe' }, 400);
      await api('PATCH', path, { user: student, body: { title: 'Sahte sürüm', revision: viewed.revision }, status: 400 });

      const rejection = { action: 'reject', decisionNote: 'Çıktı tanımı netleşmeli. العربية 👩‍💻' };
      for (const decision of [{ action: 'approve' }, rejection]) {
        const conflict = await decide(advisor, viewed, decision, 409);
        assert.equal(conflict.json.error.code, 'PROJECT_REVISION_CONFLICT');
      }
      assert.deepEqual((await api('GET', path, { user: advisor })).json.data, unchanged);

      const [metadataBefore] = await database.query('SELECT name FROM SequelizeMeta ORDER BY name');
      const migration = '20261207000100-add-project-revision.js';
      assert(metadataBefore.some(({ name }) => name === migration));
      const rollback = spawnSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'),
        'db:migrate:undo', '--env', 'runtime', '--name', migration], { encoding: 'utf8' });
      assert.equal(rollback.status, 1);
      assert.match(rollback.stderr, /Cannot remove project revisions while projects exist/);
      assert.deepEqual((await database.query('SELECT name FROM SequelizeMeta ORDER BY name'))[0], metadataBefore);
      assert.deepEqual((await api('GET', path, { user: advisor })).json.data, unchanged);
      for (const decision of [{ action: 'approve' }, rejection]) {
        const conflict = await decide(advisor, viewed, decision, 409);
        assert.equal(conflict.json.error.code, 'PROJECT_REVISION_CONFLICT');
      }
      assert.deepEqual((await api('GET', path, { user: advisor })).json.data, unchanged);
      for (const blank of ['\u200B\u200D', '\u0000\t\u2060', '\x01\x7F', '\u2800']) {
        await decide(advisor, edited, { ...rejection, decisionNote: blank }, 400);
      }
      const rejected = (await decide(advisor, edited, rejection)).json.data;
      assert.equal(rejected.decisionNote, rejection.decisionNote);
      assert.equal(rejected.revision, edited.revision);

      const resubmitted = (await api('PATCH', path, { user: student, body: { action: 'resubmit', advisorId: advisor.id } })).json.data;
      assert.equal(resubmitted.revision, rejected.revision + 1);
      assert.equal(resubmitted.advisorId, rejected.advisorId);
      assert.equal(resubmitted.decisionNote, null);
      const beforeDecisions = (await api('GET', path, { user: advisor })).json.data;
      for (const decision of [{ action: 'approve' }, rejection]) {
        assert.equal((await decide(advisor, rejected, decision, 409)).json.error.code, 'PROJECT_REVISION_CONFLICT');
      }
      assert.deepEqual((await api('GET', path, { user: advisor })).json.data, beforeDecisions);
      const approved = await decide(advisor, resubmitted, { action: 'approve' });
      assert.equal(approved.json.data.status, 'active');
      assert.equal(approved.json.data.revision, resubmitted.revision);
    });

    await t.test('strictly decodes queries on read and write routes and searches Turkish titles', async () => {
      const project = await create(student, advisor, { title: 'Öğrenci + Türkçe %' });
      const before = (await api('GET', projectPath(project), { user: advisor })).json.data;
      const list = await api('GET', '/projects?q=%C3%96%C4%9Frenci+%2B+T%C3%BCrk%C3%A7e+%25&type=thesis&status=pending&page=1&pageSize=1', { user: student });
      assert.deepEqual(list.json.meta, { page: 1, pageSize: 1, total: 1 });
      assert.equal(list.json.data[0].id, project.id);
      for (const path of ['/projects?q=%FF', '/projects?%2=1', '/projects?q=x&%71=y', '/advisors?x=1']) {
        await api('GET', path, { user: student, status: 400 });
      }
      await api('GET', '/students?q=%', { user: advisor, status: 400 });
      await api('PATCH', `${projectPath(project)}?q=1`, { user: student, body: { title: 'Ignored' }, status: 400 });
      await api('DELETE', `${projectPath(project)}?x=1`, { user: student, status: 400 });
      assert.deepEqual((await api('GET', projectPath(project), { user: advisor })).json.data, before);
    });

    await t.test('preserves legacy text when changing an unrelated field and validates new text', async () => {
      const project = await create(student, advisor);
      const path = projectPath(project);
      const legacyTitle = '\u200b\u200d';
      await database.query('UPDATE projects SET title = $title WHERE id = $id', {
        bind: { title: legacyTitle, id: project.id },
      });
      const updated = await api('PATCH', path, { user: student, body: { advisorId: otherAdvisor.id } });
      assert.equal(updated.json.data.title, legacyTitle);
      assert.equal(updated.json.data.advisorId, otherAdvisor.id);
      assert.equal(updated.json.data.revision, project.revision + 1);
      await api('PATCH', path, { user: student, body: { title: legacyTitle }, status: 400 });
    });

    await t.test('serializes competing decisions and preserves changes to different fields', async () => {
      const project = await create(student, advisor);
      await Promise.all([
        api('PATCH', projectPath(project), { user: student, body: { title: 'Parallel title' } }),
        api('PATCH', projectPath(project), { user: student, body: { description: 'Parallel description' } }),
      ]);
      const reviewed = (await api('GET', projectPath(project), { user: advisor })).json.data;
      assert.equal(reviewed.revision, project.revision + 2);
      const decisions = await Promise.all([
        decide(advisor, reviewed, { action: 'approve' }, null),
        decide(advisor, reviewed, { action: 'reject', decisionNote: 'Revizyon' }, null),
      ]);
      assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409]);
      const winner = decisions.find(({ status }) => status === 200).json.data;
      const current = (await api('GET', projectPath(project), { user: student })).json.data;
      assert.equal(current.status, winner.status);
      assert.equal(current.title, 'Parallel title');
      assert.equal(current.description, 'Parallel description');
    });

    await t.test('serializes a competing student edit and advisor decision on the reviewed revision', async () => {
      const project = await create(student, advisor);
      const [edit, decision] = await Promise.all([
        api('PATCH', projectPath(project), { user: student, body: { title: 'Eşzamanlı düzenleme' }, status: null }),
        decide(advisor, project, { action: 'approve' }, null),
      ]);
      assert.deepEqual([edit.status, decision.status].sort(), [200, 409]);
      const current = (await api('GET', projectPath(project), { user: student })).json.data;
      if (edit.status === 200) {
        assert.equal(decision.json.error.code, 'PROJECT_REVISION_CONFLICT');
        assert.equal(current.status, 'pending');
        assert.equal(current.revision, project.revision + 1);
        assert.equal(current.title, edit.json.data.title);
      } else {
        assert.equal(edit.json.error.code, 'INVALID_PROJECT_STATE');
        assert.equal(current.status, 'active');
        assert.equal(current.revision, project.revision);
        assert.equal(current.title, project.title);
      }
    });

    await t.test('serializes simultaneous retries, binds the payload, and permits deliberate new applications', async () => {
      const body = { advisorId: advisor.id, title: 'Tek işlem başvurusu', description: 'Araştırma planı', type: 'thesis' };
      const key = randomBytes(16).toString('hex');
      const submit = (options = {}) => api('POST', '/projects', { user: student, body, key, status: 201, ...options });
      const [created, repeated] = await Promise.all([submit(), submit({ body: { type: body.type, ...body } })]);
      const id = created.json.data.id;
      assert.deepEqual(created.json, repeated.json);
      assert.equal(repeated.headers.get('Location'), `/api/projects/${id}`);
      assert.equal((await api('GET', `/projects?q=${encodeURIComponent(body.title)}`, { user: student })).json.meta.total, 1);
      const conflict = await submit({ body: { ...body, title: 'Başka başlık' }, status: 409 });
      assert.equal(conflict.json.error.code, 'PROJECT_SUBMISSION_CONFLICT');
      const contestedKey = randomBytes(16).toString('hex');
      const contested = await Promise.all(['Birinci işlem', 'İkinci işlem'].map((title) => (
        submit({ key: contestedKey, body: { ...body, title }, status: null })
      )));
      assert.deepEqual(contested.map(({ status }) => status).sort(), [201, 409]);
      assert.equal(contested.find(({ status }) => status === 409).json.error.code, 'PROJECT_SUBMISSION_CONFLICT');
      const newApplication = await submit({ key: randomBytes(16).toString('hex') });
      assert.notEqual(newApplication.json.data.id, id);
      const anotherStudent = await submit({ user: outsider });
      assert.equal(anotherStudent.json.data.studentId, outsider.id);
      assert.notEqual(anotherStudent.json.data.id, id);

      await api('DELETE', `/projects/${id}`, { user: student, status: 204 });
      const gone = await submit({ status: 410 });
      assert.equal(gone.json.error.code, 'PROJECT_SUBMISSION_GONE');
      assert.equal((await api('GET', `/projects?q=${encodeURIComponent(body.title)}`, { user: student })).json.meta.total, 1);
    });

    await t.test('rolls back a failed submission and rejects ledger down once keys exist', async () => {
      const key = randomBytes(16).toString('hex');
      const body = { advisorId: student.id, title: 'Atomik başvuru', description: 'Araştırma planı', type: 'thesis' };
      const invalid = await api('POST', '/projects', { user: student, body, key, status: 400 });
      assert.equal(invalid.json.error.code, 'INVALID_PROJECT_PARTICIPANTS');
      const query = () => database.query('SELECT operation_key, project_id FROM project_submissions WHERE student_id = $id AND operation_key = $key',
        { bind: { id: student.id, key } });
      assert.deepEqual((await query())[0], []);
      const created = await api('POST', '/projects', { user: student, body: { ...body, advisorId: advisor.id }, key, status: 201 });
      const expected = [{ operation_key: key, project_id: created.json.data.id }];
      assert.deepEqual((await query())[0], expected);

      const migration = '20261208000100-create-project-submissions.js';
      const rollback = spawnSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'),
        'db:migrate:undo', '--env', 'runtime', '--name', migration], { encoding: 'utf8' });
      assert.equal(rollback.status, 1);
      assert.match(rollback.stderr, /Cannot remove recorded project submissions/);
      assert((await database.query('SELECT name FROM SequelizeMeta'))[0].some(({ name }) => name === migration));
      assert.deepEqual((await query())[0], expected);
      const replay = await api('POST', '/projects', { user: student, body: { ...body, advisorId: advisor.id }, key, status: 201 });
      assert.equal(replay.json.data.id, created.json.data.id);
    });
  } finally {
    await database.close();
  }
});
