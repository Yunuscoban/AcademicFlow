const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

test('dashboard reads complete scoped totals and bounded feeds over isolated MySQL and HTTP', { timeout: 30000 }, async () => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.DB_NAME, 'academicflow_auth_test');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineMeeting } = require('./src/models/meeting');
  const { defineFeedback } = require('./src/models/feedback');
  const { createDashboardService } = require('./src/services/dashboard.service');
  const db = createDatabase();
  try {
    const [[{ name }]] = await db.query('SELECT DATABASE() AS name');
    assert.equal(name, 'academicflow_auth_test');
    const User = defineUser(db);
    const Project = defineProject(db, User);
    const Meeting = defineMeeting(db, Project);
    const Feedback = defineFeedback(db, Project, User);
    const password = randomBytes(24).toString('hex');
    const passwordHash = await require('bcrypt').hash(password, 12);
    const origin = 'http://127.0.0.1:3000';
    async function account(label, role) {
      const email = `dashboard-${label}@example.test`;
      const { id } = await User.create({ fullName: label, email, role, passwordHash });
      const response = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }) });
      assert.equal(response.status, 200);
      return { id, role, cookie: response.headers.getSetCookie()[0].split(';')[0] };
    }
    async function dashboard(actor) {
      const response = await fetch(`${origin}/api/dashboard`, { headers: { Cookie: actor.cookie } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const { data } = await response.json();
      assert.deepEqual(data.viewer, { id: actor.id, role: actor.role });
      return data;
    }

    const advisor = await account('advisor', 'advisor');
    const student = await account('student', 'student');
    const peer = await account('peer', 'student');
    const otherAdvisor = await account('other-advisor', 'advisor');
    const empty = await account('empty', 'student');
    const at = new Date();
    const title = 'Dashboard scoped project';
    const base = { advisorId: advisor.id, studentId: student.id, title, description: 'Academic project description', type: 'thesis', status: 'active', progress: 37, updatedAt: at };
    const queue = Array.from({ length: 51 }, () => ({ ...base, status: 'pending', progress: 0 }));
    const main = await Project.create(base);
    const completed = await Project.create({ ...base, status: 'completed', progress: 100 });
    await Project.bulkCreate([...queue, { ...base, status: 'rejected', progress: 0, decisionNote: 'Needs changes' },
      { ...base, studentId: peer.id }, { ...base, advisorId: otherAdvisor.id, title: 'Student only project' }]);
    const upcoming = [];
    const meeting = (startsAt, status) => Meeting.create({ projectId: main.id, startsAt, endsAt: new Date(+startsAt + 60000), status });
    await meeting(new Date(+at - 1), 'approved');
    await meeting(at, 'approved');
    upcoming.push(await meeting(new Date(+at + 1), 'approved'));
    upcoming.push(await meeting(new Date(+at + 1), 'approved'));
    const tomorrow = +at + 86400000;
    await meeting(new Date(tomorrow), 'approved');
    for (let i = 0; i < 7; i++) await meeting(new Date(tomorrow + i), 'pending');
    const latest = await Feedback.create({ projectId: completed.id, advisorId: advisor.id, body: '🧭'.repeat(221), createdAt: at });
    await Feedback.create({ projectId: main.id, advisorId: advisor.id, body: 'Earlier note', createdAt: at });

    const studentView = await dashboard(student);
    const advisorView = await dashboard(advisor);
    assert.deepEqual(studentView.projects.totals, { total: 55, active: 2, pending: 51, completed: 1, rejected: 1 });
    assert.deepEqual(advisorView.projects.totals, { ...studentView.projects.totals, students: 2 });
    assert.equal(advisorView.projects.queue.length, 4);
    assert.equal(studentView.projects.queue.length, 1);
    assert.equal(advisorView.projects.active.some(({ title }) => title === 'Student only project'), false);
    assert.equal(studentView.projects.active.some(({ participant }) => participant === 'other-advisor'), true);
    assert.equal(studentView.projects.active.find(({ id }) => id === main.id).progress, 37);
    assert.equal(studentView.meetings.pendingTotal, 7);
    assert.equal(studentView.meetings.pending.length, 4);
    assert.equal(studentView.meetings.upcoming.length, 1);
    assert.equal(advisorView.feedback[1].id, latest.id);
    assert.equal(advisorView.feedback[1].projectId, completed.id);
    assert.equal(Array.from(advisorView.feedback[1].excerpt).length, 220);
    assert.equal(advisorView.feedback[1].truncated, 1);
    const peerView = await dashboard(peer);
    assert.equal(peerView.projects.totals.total, 1);
    assert.deepEqual(peerView.feedback, []);
    assert.equal(peerView.meetings.pendingTotal, 0);
    const emptyView = await dashboard(empty);
    assert.equal(emptyView.projects.totals.total, 0);
    assert.deepEqual(emptyView.meetings.upcoming, []);
    const fixed = await createDashboardService(db, { now: () => at })(student);
    assert.deepEqual(fixed.meetings.upcoming.slice(0, 2).map(({ id }) => id), upcoming.map(({ id }) => id));
    assert.equal(fixed.meetings.upcoming.length, 3);

    const pending = await Project.create({ ...base, studentId: empty.id, advisorId: otherAdvisor.id, status: 'pending', progress: 0 });
    const directory = async () => {
      const response = await fetch(`${origin}/api/students`, { headers: { Cookie: otherAdvisor.cookie } });
      assert.equal(response.status, 200);
      return (await response.json()).data.map(({ id }) => id);
    };
    const before = await dashboard(otherAdvisor);
    assert.deepEqual(await directory(), [student.id]);
    assert.equal(before.projects.totals.students, 1);

    const databaseWithConcurrentApproval = {
      transaction: db.transaction.bind(db),
      async query(sql, options) {
        const rows = await db.query(sql, options);
        if (sql.includes('COUNT(*) AS total')) {
          const approval = await fetch(`${origin}/api/projects/${pending.id}/tracking`, {
            method: 'PATCH', headers: { Origin: origin, Cookie: otherAdvisor.cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'approve', expectedRevision: pending.revision }),
          });
          assert.equal(approval.status, 200);
        }
        return rows;
      },
    };
    const snapshot = await createDashboardService(databaseWithConcurrentApproval)(otherAdvisor);
    assert.deepEqual(snapshot.projects.totals, before.projects.totals);
    assert.deepEqual(snapshot.projects.active, before.projects.active);
    assert.deepEqual(snapshot.projects.queue, before.projects.queue);
    assert.equal(snapshot.projects.queue[0].id, pending.id);
    const after = await dashboard(otherAdvisor);
    assert.equal(after.projects.totals.pending, 0);
    assert.equal(after.projects.totals.active, 2);
    assert.equal(after.projects.totals.students, (await directory()).length);
  } finally {
    await db.close();
  }
});
