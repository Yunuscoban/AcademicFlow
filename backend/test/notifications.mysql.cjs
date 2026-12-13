const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

const origin = 'http://127.0.0.1:3000';
const key = () => randomBytes(16).toString('hex');
const endpoint = '/notifications';
const migration = '20261213000100-create-notifications.js';

async function api(method, path, { actor, body, operationKey, status = 200 } = {}) {
  const headers = { Origin: origin };
  if (actor) headers.Cookie = actor.cookie;
  if (body) headers['Content-Type'] = 'application/json';
  if (operationKey) headers['Idempotency-Key'] = operationKey;
  const response = await fetch(`${origin}/api${path}`, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  const content = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${content}`);
  return { data: content ? JSON.parse(content) : null, headers: response.headers };
}

test('notification delivery, privacy and read semantics over HTTP and isolated MySQL', { timeout: 50000 }, async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === 'academicflow_auth_test' && process.env.DB_HOST === 'db');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineMeeting } = require('./src/models/meeting');
  const { defineFeedback } = require('./src/models/feedback');
  const { defineNotification } = require('./src/models/notification');
  const { createNotificationService } = require('./src/services/notification.service');
  const { createProjectService } = require('./src/services/project.service');
  const db = createDatabase();
  try {
    const [[{ name }]] = await db.query('SELECT DATABASE() AS name');
    assert.equal(name, 'academicflow_auth_test');
    const User = defineUser(db);
    const Project = defineProject(db, User);
    const Meeting = defineMeeting(db, Project);
    const Feedback = defineFeedback(db, Project, User);
    const Notification = defineNotification(db, { User, Project, Meeting, Feedback });
    const notifications = createNotificationService({ Notification, User });
    const password = randomBytes(32).toString('hex');
    const passwordHash = await require('bcrypt').hash(password, 12);

    async function login(label, role) {
      const email = `notify-${label}@example.test`;
      const { id } = await User.create({ fullName: label, email, role, passwordHash });
      const { headers } = await api('POST', '/auth/login', { body: { email, password } });
      return { id, role, cookie: headers.getSetCookie()[0].split(';')[0] };
    }
    const student = await login('student', 'student');
    const advisor = await login('advisor', 'advisor');
    const newAdvisor = await login('new-advisor', 'advisor');
    const outsider = await login('outsider', 'student');
    const projectInput = { advisorId: advisor.id, title: 'Private project title', description: 'Project description', type: 'thesis' };
    const create = (operationKey, body = projectInput) => api('POST', '/projects', { actor: student, body, operationKey, status: 201 }).then(({ data }) => data.data);
    const history = (actor, query = '?pageSize=50') => api('GET', endpoint + query, { actor }).then(({ data }) => data);
    const unread = (actor) => api('GET', `${endpoint}/unread-count`, { actor }).then(({ data }) => data.data.count);
    const markOne = (actor, id, status = 204) => api('PATCH', `${endpoint}/${id}/read`, { actor, status });
    const readAll = (actor) => api('PATCH', `${endpoint}/read-all`, { actor }).then(({ data }) => data.data.updated);
    const edit = (project, body) => api('PATCH', `/projects/${project.id}`, { actor: student, body }).then(({ data }) => data.data);
    const track = (project, body, actor = advisor, status = 200) => api('PATCH', `/projects/${project.id}/tracking`, { actor, body, status });
    const byProject = async (actor, item) => (await history(actor)).data.filter(({ target }) => target?.projectId === item.id);
    const types = async (actor, item) => (await byProject(actor, item)).map(({ type }) => type).reverse();

    let active;
    await t.test('delivers unique project events and protects reassigned or deleted targets', async () => {
      assert.deepEqual(await history(outsider, ''), { data: [], meta: { page: 1, pageSize: 10, total: 0, unreadTotal: 0 } });
      const submissionKey = key();
      const [first, retry] = await Promise.all([create(submissionKey), create(submissionKey)]);
      assert.equal(first.id, retry.id);
      assert.deepEqual(await types(advisor, first), ['project_submitted']);
      assert.equal(await unread(student), 0);
      const original = (await byProject(advisor, first))[0];
      let changed = await edit(first, { advisorId: newAdvisor.id });
      await edit(changed, { advisorId: newAdvisor.id });
      assert.deepEqual(await types(newAdvisor, first), ['project_assigned']);
      const old = (await history(advisor)).data.find(({ id }) => id === original.id);
      assert.deepEqual(old, { id: original.id, createdAt: original.createdAt, readAt: null, type: 'unavailable', target: null });
      await api('GET', `/projects/${first.id}`, { actor: advisor, status: 404 });
      await track(first, { action: 'approve', expectedRevision: first.revision }, newAdvisor, 409);
      await track(first, { action: 'reject', decisionNote: 'Private decision', expectedRevision: changed.revision }, newAdvisor);
      changed = await edit(changed, { action: 'resubmit', advisorId: advisor.id });
      assert.deepEqual(await types(advisor, first), ['project_submitted', 'project_resubmitted']);
      assert.deepEqual(await types(student, first), ['project_rejected']);
      const archived = (await byProject(advisor, first)).map(({ id }) => id);
      await api('DELETE', `/projects/${first.id}`, { actor: student, status: 204 });
      const adviserHistory = (await history(advisor)).data.filter(({ id }) => archived.includes(id));
      assert.equal(adviserHistory.length, 2);
      assert(adviserHistory.every(({ type, target }) => type === 'unavailable' && target === null));

      active = await create();
      await track(active, { action: 'approve', expectedRevision: active.revision });
      const progress = { action: 'update_progress', progress: 25 };
      await Promise.all([track(active, progress), track(active, progress)]);
      await track(active, { ...progress, progress: 45 });
      await track(active, progress);
      assert.deepEqual(await types(student, active), ['project_approved', 'project_progress_changed', 'project_progress_changed', 'project_progress_changed']);
    });

    await t.test('delivers meeting events to the other participant and preserves keyed replays', async () => {
      const createMeeting = (slot, operationKey) => api('POST', `/projects/${active.id}/meetings`, {
        actor: student, operationKey, status: 201,
        body: { startsAt: `2036-05-10T${slot}:00:00Z`, endsAt: `2036-05-10T${slot}:30:00Z`, requestNote: 'Private meeting note' },
      }).then(({ data }) => data.data);
      const change = (meeting, action, { actor = advisor, status = 200, ...notes } = {}) =>
        api('PATCH', `/meetings/${meeting.id}/status`, { actor, body: { action, ...notes }, status });
      const operationKey = key();
      const [approved, duplicate] = await Promise.all([createMeeting('09', operationKey), createMeeting('09', operationKey)]);
      assert.equal(approved.id, duplicate.id);
      await change(approved, 'approve');
      await change(approved, 'approve', { status: 409 });
      await change(approved, 'cancel', { actor: student });
      const rejected = await createMeeting('10', key());
      await change(rejected, 'reject', { decisionNote: 'Private rejection' });
      const cancelled = await createMeeting('11', key());
      await change(cancelled, 'approve');
      await change(cancelled, 'cancel', { decisionNote: 'Private cancellation' });
      const completed = await createMeeting('12', key());
      await change(completed, 'approve');
      await Meeting.update({ startsAt: new Date('2020-01-01T00:00:00Z'), endsAt: new Date('2020-01-01T01:00:00Z') }, { where: { id: completed.id } });
      await change(completed, 'complete', { outcome: 'Private outcome' });
      const meetingTypes = async (actor, meeting) => (await byProject(actor, active))
        .filter(({ target }) => target.meetingId === meeting.id).map(({ type }) => type).reverse();
      assert.deepEqual(await meetingTypes(advisor, approved), ['meeting_requested', 'meeting_cancelled']);
      assert.deepEqual(await meetingTypes(student, approved), ['meeting_approved']);
      assert.deepEqual(await meetingTypes(student, rejected), ['meeting_rejected']);
      assert.deepEqual(await meetingTypes(student, cancelled), ['meeting_approved', 'meeting_cancelled']);
      assert.deepEqual(await meetingTypes(student, completed), ['meeting_approved', 'meeting_completed']);
      assert(!JSON.stringify(await byProject(student, active)).includes('Private outcome'));
    });

    await t.test('uses one transaction for publication and writes exactly one completion event', async () => {
      const failed = createProjectService(Project, User, Meeting, Feedback, { async publish(...args) {
        await notifications.publish(...args);
        throw new Error('simulated after insert');
      } });
      const before = await Notification.count();
      await assert.rejects(failed.updateTracking(advisor, active.id, { action: 'update_progress', progress: 80 }), /simulated after insert/);
      assert.equal((await Project.findByPk(active.id)).progress, 25);
      assert.equal(await Notification.count(), before);

      const feedbackKey = key();
      const postNote = (operationKey) => api('POST', `/projects/${active.id}/feedback`, {
        actor: advisor, body: { body: 'Private feedback message' }, operationKey, status: 201,
      }).then(({ data }) => data.data);
      const [note, replay] = await Promise.all([postNote(feedbackKey), postNote(feedbackKey)]);
      assert.equal(note.id, replay.id);
      await postNote(key());
      await track(active, { action: 'complete' });
      await postNote(feedbackKey);
      assert.deepEqual((await types(student, active)).slice(-3), ['feedback_created', 'feedback_created', 'project_completed']);
      const summary = (await byProject(student, active)).find(({ target }) => target.feedbackId === note.id);
      assert.equal(summary.target.kind, 'feedback');
      assert(!JSON.stringify(summary).includes('Private feedback message'));
    });

    await t.test('paginates deterministically, matches list snapshots and updates reads only once', async () => {
      const total = await unread(student);
      await Notification.update({ createdAt: new Date('2033-01-01T00:00:00Z') }, { where: { recipientId: student.id } });
      const first = await history(student, '?status=unread&pageSize=2');
      const second = await history(student, '?status=unread&page=2&pageSize=2');
      const ids = [...first.data, ...second.data].map(({ id }) => id);
      assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
      assert.equal(new Set(ids).size, 4);
      assert.equal(first.meta.total, total);
      await markOne(outsider, ids[0], 404);
      await markOne(student, 4294967295, 404);

      const readerModel = { sequelize: {
        transaction: db.transaction.bind(db), async query(sql, options) {
          const rows = await db.query(sql, options);
          if (sql.includes('COUNT(*)')) await markOne(student, ids[0]);
          return rows;
        },
      } };
      const snapshot = await createNotificationService({ Notification: readerModel, User }).list(student, {
        status: 'unread', page: 1, pageSize: 2, includePreview: true,
      });
      assert.deepEqual(snapshot.data.map(({ id }) => id), ids.slice(0, 2));
      assert.equal(snapshot.meta.total, total);
      assert.equal(snapshot.meta.unreadTotal, total);
      assert.deepEqual(snapshot.preview.map(({ id, readAt }) => [id, readAt]), ids.map((id) => [id, null]));

      const firstRead = (await history(student, '?status=read')).data[0];
      const withPreview = await history(student, '?status=read&includePreview=1');
      assert.equal(withPreview.meta.total, 1);
      assert.equal(withPreview.meta.unreadTotal, total - 1);
      assert.deepEqual(withPreview.preview.map(({ id }) => id), ids);
      assert.equal(firstRead.id, ids[0]);
      assert(firstRead.readAt);
      await markOne(student, ids[0]);
      assert.equal((await history(student, '?status=read')).data[0].readAt, firstRead.readAt);
      assert.equal(await unread(student), total - 1);
      assert.equal(await unread(outsider), 0);
      assert.equal(await readAll(student), total - 1);
      assert.equal(await readAll(student), 0);
      assert.equal((await history(student, '?status=unread')).meta.total, 0);
    });

    await t.test('leaves a publication started during a bulk read unread', async () => {
      const locked = Promise.withResolvers();
      const resume = Promise.withResolvers();
      const bulk = createNotificationService({ Notification, User: { async findByPk(...args) {
        const row = await User.findByPk(...args);
        locked.resolve();
        await resume.promise;
        return row;
      } } });
      const updating = bulk.markAllRead(student.id);
      await locked.promise;
      const started = Promise.withResolvers();
      const published = db.transaction((transaction) => {
        started.resolve();
        return notifications.publish('project_progress_changed', { actorId: advisor.id, recipientId: student.id, projectId: active.id }, transaction);
      });
      await started.promise;
      resume.resolve();
      assert.equal(await updating, 0);
      await published;
      assert.equal(await unread(student), 1);
    });

    await t.test('adopts committed notification DDL after interruption and protects history on rollback', async () => {
      const run = (...args) => spawnSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'), ...args, '--env', 'runtime'], { encoding: 'utf8' });
      const rows = () => Notification.findAll({ order: [['id', 'ASC']], raw: true });
      const metadata = async () => (await db.query('SELECT name FROM SequelizeMeta ORDER BY name'))[0];
      const before = await rows();
      const applied = await metadata();
      assert(before.length > 0);
      assert(applied.some(({ name }) => name === migration));
      await db.query('DELETE FROM SequelizeMeta WHERE name = $migration', { bind: { migration } });
      const recovered = run('db:migrate', '--to', migration);
      assert.equal(recovered.status, 0, recovered.stderr);
      const undone = run('db:migrate:undo', '--name', migration);
      assert.notEqual(undone.status, 0);
      assert.match(undone.stderr, /Cannot remove recorded notifications/);
      assert.deepEqual(await rows(), before);
      assert.deepEqual(await metadata(), applied);
    });
  } finally {
    await db.close();
  }
});
