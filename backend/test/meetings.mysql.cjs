const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

const origin = 'http://127.0.0.1:3000';
const schema = 'academicflow_auth_test';
const migration = '20261208000200-create-meetings.js';
const at = (day, hour) => new Date(Date.UTC(2035, 2, day, hour));
const slot = (day, start = 9, end = 10) => ({ startsAt: at(day, start), endsAt: at(day, end) });
const mysqlError = (errno) => (error) => error?.parent?.errno === errno;

test('meeting workflow on isolated MySQL', async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === schema
    && process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user');

  const { createDatabase } = require('./src/config/database');
  const { defineMeeting } = require('./src/models/meeting');
  const { defineFeedback } = require('./src/models/feedback');
  const { defineProject } = require('./src/models/project');
  const { defineUser } = require('./src/models/user');
  const { createMeetingService } = require('./src/services/meeting.service');
  const { createProjectService } = require('./src/services/project.service');
  const database = createDatabase();
  try {
    const [[actual]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(actual.name, schema);
    const User = defineUser(database);
    const Project = defineProject(database, User);
    const Meeting = defineMeeting(database, Project);
    let time = at(1, 0);
    const service = createMeetingService({ Meeting, Project, User }, { now: () => time });
    const projects = createProjectService(Project, User, Meeting, defineFeedback(database, Project, User));
    const password = randomBytes(32).toString('hex');
    const passwordHash = await require('bcrypt').hash(password, 12);
    const account = (name, role) => User.create({ fullName: name, email: `meeting-${name}@example.test`, role, passwordHash });
    const student = await account('student', 'student');
    const otherStudent = await account('other-student', 'student');
    const advisor = await account('advisor', 'advisor');
    const otherAdvisor = await account('other-advisor', 'advisor');
    const laterStudent = await account('later-student', 'student');
    const project = (owner = student, assignee = advisor, status = 'active') => Project.create({
      studentId: owner.id, advisorId: assignee.id, title: 'Görüşme projesi', description: 'Araştırma planı', type: 'thesis', status,
    });
    const request = (owner, item, times) => service.request(owner, item.id, times);
    const step = (actor, meeting, action, noteFields = {}) => service.updateStatus(actor, meeting.id, { action, ...noteFields });

    await t.test('stores UTC milliseconds, uses the project participants and enforces database constraints', async () => {
      const item = await project();
      const startsAt = new Date('2035-03-03T12:00:00.001+03:00');
      const endsAt = new Date('2035-03-03T12:00:00.002+03:00');
      const meeting = await request(student, item, { startsAt, endsAt, requestNote: 'Tez taslağı görüşmesi 📚' });
      const [[saved]] = await database.query(`
        SELECT DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s.%f') AS starts,
          DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s.%f') AS ends FROM meetings WHERE id = $id
      `, { bind: { id: meeting.id } });
      assert.deepEqual(saved, { starts: '2035-03-03 09:00:00.001000', ends: '2035-03-03 09:00:00.002000' });
      const [associated] = await item.getMeetings();
      const assignedProject = await associated.getProject();
      assert.equal(associated.status, 'pending');
      assert.equal(assignedProject.studentId, student.id);
      assert.equal(assignedProject.advisorId, advisor.id);
      assert.equal(associated.startsAt.toISOString(), startsAt.toISOString());

      const queryInterface = database.getQueryInterface();
      const indexes = await queryInterface.showIndex('meetings');
      assert.deepEqual(indexes.find(({ name }) => name === 'meetings_project_status_starts_idx').fields
        .map(({ attribute }) => attribute), ['project_id', 'status', 'starts_at']);
      const row = { project_id: item.id, starts_at: saved.starts, ends_at: saved.ends, created_at: saved.starts, updated_at: saved.starts };
      const insert = (changes) => queryInterface.bulkInsert('meetings', [{ ...row, ...changes }]);
      for (const [fields, constraint] of [
        [{ ends_at: saved.starts }, 'meetings_interval_chk'], [{ starts_at: saved.ends }, 'meetings_interval_chk'],
        [{ status: 'Approved' }, 'meetings_status_chk'], [{ status: 'approved ' }, 'meetings_status_chk'],
        [{ status: 'unknown' }, 'meetings_status_chk'], [{ status: 'rejected', decision_note: ' ' }, 'meetings_rejection_note_chk'],
        [{ status: 'completed' }, 'meetings_completion_outcome_chk'],
      ]) {
        await assert.rejects(insert(fields), (error) => mysqlError(3819)(error) && error.message.includes(constraint));
      }
      await assert.rejects(insert({ project_id: 4294967295 }), mysqlError(1452));
      await assert.rejects(database.query('UPDATE projects SET id = 4294967295 WHERE id = $id', { bind: { id: item.id } }), mysqlError(1451));
      await assert.rejects(item.destroy(), mysqlError(1451));
      await insert({ starts_at: '1000-01-01 00:00:00.000', ends_at: '9999-12-31 23:59:59.999' });
    });

    await t.test('limits requests to the owning student and future intervals on an active project', async () => {
      const item = await project();
      const inactive = await project(student, advisor, 'pending');
      await assert.rejects(request(advisor, item, slot(4)), { status: 403 });
      await assert.rejects(request(otherStudent, item, slot(4)), { status: 404 });
      await assert.rejects(request(student, inactive, slot(4)), { code: 'INVALID_PROJECT_STATE' });
      await assert.rejects(request(student, item, slot(1, 0, 1)), { code: 'MEETING_START_PASSED' });
      await assert.rejects(request(student, item, slot(4, 9, 9)), { code: 'VALIDATION_ERROR' });
      await assert.rejects(request(student, item, { ...slot(4), requestNote: '\u200b\0' }), { code: 'VALIDATION_ERROR' });
      assert.equal(await Meeting.count({ where: { projectId: item.id } }), 0);
    });

    await t.test('enforces roles, final states, time boundaries and required reasons and results', async () => {
      const item = await project();
      const rejected = await request(student, item, slot(10));
      const cancelled = await request(student, item, slot(11));
      const performed = await request(student, item, slot(12));
      const missed = await request(student, item, slot(13));
      const cancelledBeforeStart = await request(student, item, slot(14));
      for (const body of [undefined, null, { action: ['approve'] }, { action: { toString: () => 'approve' } }]) {
        await assert.rejects(service.updateStatus(advisor, rejected.id, body), { status: 400, code: 'VALIDATION_ERROR' });
      }
      await assert.rejects(service.request(student, item.id, null), { status: 400, code: 'VALIDATION_ERROR' });
      assert.equal((await rejected.reload()).status, 'pending');
      assert.equal(await Meeting.count({ where: { projectId: item.id } }), 5);
      await assert.rejects(step(student, rejected, 'approve'), { status: 403 });
      await assert.rejects(step(otherAdvisor, rejected, 'reject', { decisionNote: 'Geçersiz' }), { status: 404 });
      await assert.rejects(step(advisor, rejected, 'cancel', { decisionNote: 'Gerekçe' }), { code: 'INVALID_MEETING_STATE' });
      for (const meeting of [performed, missed, cancelledBeforeStart]) await step(advisor, meeting, 'approve');
      assert.equal((await step(student, cancelledBeforeStart, 'cancel')).status, 'cancelled');
      try {
        time = at(10, 9);
        await assert.rejects(step(advisor, rejected, 'approve'), { code: 'MEETING_START_PASSED' });
        await assert.rejects(step(advisor, rejected, 'reject', { decisionNote: '\u200b' }), { code: 'VALIDATION_ERROR' });
        assert.equal((await step(advisor, rejected, 'reject', { decisionNote: 'Saat uygun değildi.' })).status, 'rejected');
        await assert.rejects(step(advisor, rejected, 'approve'), { code: 'INVALID_MEETING_STATE' });
        time = at(11, 10);
        assert.equal((await step(student, cancelled, 'cancel')).status, 'cancelled');
        time = at(12, 9);
        await assert.rejects(step(student, performed, 'cancel'), { code: 'INVALID_MEETING_STATE' });
        time = at(12, 10);
        await assert.rejects(step(advisor, performed, 'complete', { outcome: 'Erken sonuç' }), { code: 'INVALID_MEETING_STATE' });
        time = new Date(time.getTime() + 1);
        await assert.rejects(step(advisor, performed, 'complete'), { code: 'VALIDATION_ERROR' });
        const done = await step(advisor, performed, 'complete', { outcome: 'Araştırma kaynakları belirlendi.' });
        assert.equal(done.status, 'completed');
        assert.equal(done.outcome, 'Araştırma kaynakları belirlendi.');
        await assert.rejects(step(advisor, done, 'cancel', { decisionNote: 'Geçersiz' }), { code: 'INVALID_MEETING_STATE' });
        time = at(13, 11);
        await assert.rejects(step(advisor, missed, 'cancel'), { code: 'VALIDATION_ERROR' });
        const noShow = await step(advisor, missed, 'cancel', { decisionNote: 'Görüşme yapılmadı.' });
        assert.equal(noShow.status, 'cancelled');
        assert.equal(noShow.decisionNote, 'Görüşme yapılmadı.');
      } finally {
        time = at(1, 0);
      }
    });

    for (const action of ['request', 'approve']) {
      await t.test(`rechecks the start boundary after the MySQL overlap query on ${action}`, async () => {
        for (const [index, delta] of [-1, 0, 1].entries()) {
          const item = await project();
          const times = slot(action === 'request' ? 15 : 16, 9 + index, 10 + index);
          const pending = action === 'approve' ? await request(student, item, times) : null;
          const requestKey = randomBytes(16).toString('hex');
          const apply = pending
            ? () => step(advisor, pending, 'approve')
            : () => service.request(student, item.id, times, { requestKey });
          const start = times.startsAt.getTime();
          time = new Date(start - 10);

          const hook = 'advance-clock-after-overlap-query';
          let overlapReads = 0;
          Meeting.addHook('afterFind', hook, (_result, options) => {
            if (options.where?.status === 'approved' && options.include?.length) {
              overlapReads += 1;
              time = new Date(start + delta);
            }
          });

          try {
            if (delta < 0) {
              const saved = await apply();
              assert.equal((await Meeting.findByPk(saved.id)).status, pending ? 'approved' : 'pending');
              if (!pending) {
                time = new Date(start + 1);
                const replay = await apply();
                assert.equal(replay.id, saved.id);
                assert.equal(await Meeting.count({ where: { projectId: item.id } }), 1);
              }
            } else {
              await assert.rejects(apply(), { status: 409, code: 'MEETING_START_PASSED' });
              if (pending) assert.equal((await pending.reload()).status, 'pending');
              else assert.equal(await Meeting.count({ where: { projectId: item.id } }), 0);
            }
            assert.equal(overlapReads, 1);
          } finally {
            Meeting.removeHook('afterFind', hook);
            time = at(1, 0);
          }
        }
      });
    }

    await t.test('blocks overlapping requests through either participant and permits touching endpoints', async () => {
      const main = await project();
      const sameStudent = await project(student, otherAdvisor);
      const sameAdvisor = await project(otherStudent, advisor);
      const independent = await project(otherStudent, otherAdvisor);
      const meeting = await request(student, main, slot(18, 9, 10));
      await step(advisor, meeting, 'approve');
      await assert.rejects(request(student, sameStudent, slot(18, 8, 11)), { code: 'MEETING_TIME_CONFLICT' });
      await assert.rejects(request(otherStudent, sameAdvisor, slot(18, 9, 10)), { code: 'MEETING_TIME_CONFLICT' });
      const adjacent = await request(otherStudent, sameAdvisor, slot(18, 10, 11));
      assert.equal((await step(advisor, adjacent, 'approve')).status, 'approved');
      const separate = await request(otherStudent, independent, slot(18, 9, 10));
      assert.equal((await step(otherAdvisor, separate, 'approve')).status, 'approved');
    });

    for (const shared of ['student', 'advisor']) {
      await t.test(`serializes parallel approvals across projects with a shared ${shared}`, async () => {
        const nextStudent = shared === 'student' ? student : otherStudent;
        const nextAdvisor = shared === 'advisor' ? advisor : otherAdvisor;
        const first = await project();
        const second = await project(nextStudent, nextAdvisor);
        const times = slot(shared === 'student' ? 20 : 21);
        const [a, b] = await Promise.all([request(student, first, times), request(nextStudent, second, times)]);
        const results = await Promise.allSettled([step(advisor, a, 'approve'), step(nextAdvisor, b, 'approve')]);
        assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
        assert.equal(results.find(({ status }) => status === 'rejected').reason.code, 'MEETING_TIME_CONFLICT');
        const rows = await Meeting.findAll({ where: { id: [a.id, b.id] } });
        assert.deepEqual(rows.map(({ status }) => status).sort(), ['approved', 'pending']);
      });
    }

    for (const [action, owner, day] of [
      ['request', laterStudent, 28], ['approve', laterStudent, 29],
      ['request', student, 30], ['approve', student, 31],
    ]) {
      const firstId = Math.min(owner.id, advisor.id);
      const order = firstId === advisor.id ? 'advisor before student' : 'student before advisor';
      await t.test(`serializes a keyed project submission with meeting ${action} (${order})`, async () => {
        const item = await project(owner, advisor);
        const times = slot(day);
        const pending = action === 'approve' ? await request(owner, item, times) : undefined;
        const input = {
          studentId: owner.id, advisorId: advisor.id, title: `Eşzamanlı başvuru ${day}`,
          description: 'Araştırma planı', type: 'thesis', submissionKey: randomBytes(16).toString('hex'),
        };
        const meetingLockedFirst = Promise.withResolvers();
        const projectReachedFirst = Promise.withResolvers();
        const continueMeeting = Promise.withResolvers();
        const deadline = Promise.withResolvers();
        const name = 'meeting-submission-overlap';
        database.addHook('afterFind', name, async (result, options) => {
          if (result instanceof User && result.id === firstId && options.transaction && options.lock === options.transaction.LOCK.UPDATE) {
            meetingLockedFirst.resolve();
            await continueMeeting.promise;
          }
        });
        database.addHook('beforeFind', name, (options) => {
          if (options.transaction && options.lock === options.transaction.LOCK.SHARE && options.where?.id === firstId) {
            projectReachedFirst.resolve();
          }
        });

        const meetingWrite = pending ? step(advisor, pending, 'approve') : request(owner, item, times);
        const deadlineTimer = setTimeout(() => deadline.reject(new Error('Expected the first participant lock before any ledger write')), 5000);
        let projectWrite;
        let results;
        try {
          await Promise.race([deadline.promise, meetingLockedFirst.promise, meetingWrite.then(() => assert.fail('Meeting lock was not observed'))]);
          projectWrite = projects.create(input);
          // Previously the FK insert had already locked the student when the submission reached this point.
          await Promise.race([deadline.promise, projectReachedFirst.promise, projectWrite.then(() => assert.fail('Project lock was not observed'))]);
        } finally {
          clearTimeout(deadlineTimer);
          continueMeeting.resolve();
          results = await Promise.allSettled([meetingWrite, projectWrite]);
          database.removeHook('beforeFind', name);
          database.removeHook('afterFind', name);
        }

        const [meeting, submission] = results;
        assert.ifError(meeting.reason);
        assert.ifError(submission.reason);
        assert.equal(meeting.value.status, pending ? 'approved' : 'pending');
        assert.equal(submission.value.status, 'pending');
        assert.equal((await projects.create(input)).id, submission.value.id);
        assert.equal(await Project.count({ where: { title: input.title, studentId: owner.id } }), 1);
        assert.equal(await Meeting.count({ where: { projectId: item.id } }), 1);
      });
    }

    await t.test('replays a keyed project after its original advisor has been removed', async () => {
      const formerAdvisor = await account('former-advisor', 'advisor');
      const input = {
        studentId: student.id, advisorId: formerAdvisor.id, title: 'Yeniden atanan başvuru',
        description: 'Araştırma planı', type: 'thesis', submissionKey: randomBytes(16).toString('hex'),
      };
      const saved = await projects.create(input);
      await projects.edit(student, saved.id, { advisorId: advisor.id });
      await formerAdvisor.destroy();
      const replayed = await projects.create(input);
      assert.equal(replayed.id, saved.id);
      assert.equal(replayed.advisorId, advisor.id);
    });

    await t.test('protects project completion, delete and participant updates when meetings exist', async () => {
      const item = await project();
      const meeting = await request(student, item, slot(23));
      const complete = () => projects.updateTracking(advisor, item.id, { action: 'complete' });
      await assert.rejects(complete(), { code: 'PROJECT_HAS_OPEN_MEETINGS' });
      await step(advisor, meeting, 'approve');
      await assert.rejects(complete(), { code: 'PROJECT_HAS_OPEN_MEETINGS' });
      await step(student, meeting, 'cancel');
      const completed = await complete();
      assert.equal(completed.status, 'completed');
      assert.equal(completed.progress, 100);
      await assert.rejects(request(student, item, slot(24)), { code: 'INVALID_PROJECT_STATE' });

      const eligibleForDeletion = await project(student, advisor, 'rejected');
      const history = await Meeting.create({ projectId: eligibleForDeletion.id, ...slot(25), status: 'cancelled' });
      await assert.rejects(projects.remove(student, eligibleForDeletion.id), { code: 'PROJECT_HAS_MEETINGS' });
      await assert.rejects(projects.updateParticipants(eligibleForDeletion.id, { advisorId: otherAdvisor.id }), { code: 'PROJECT_HAS_MEETINGS' });
      assert.equal((await Meeting.findByPk(history.id)).status, 'cancelled');
      assert.equal((await eligibleForDeletion.reload()).advisorId, advisor.id);
    });

    await t.test('serializes a meeting request against completing its project', async () => {
      const item = await project();
      const [creation, completion] = await Promise.allSettled([
        request(student, item, slot(27)), projects.updateTracking(advisor, item.id, { action: 'complete' }),
      ]);
      await item.reload();
      if (creation.status === 'fulfilled') {
        assert.equal(completion.reason.code, 'PROJECT_HAS_OPEN_MEETINGS');
        assert.equal(item.status, 'active');
        assert.equal(await Meeting.count({ where: { projectId: item.id, status: 'pending' } }), 1);
      } else {
        assert.equal(creation.reason.code, 'INVALID_PROJECT_STATE');
        assert.equal(completion.status, 'fulfilled');
        assert.equal(item.status, 'completed');
        assert.equal(await Meeting.count({ where: { projectId: item.id } }), 0);
      }
    });

    await t.test('refuses to undo a populated meetings migration without altering rows or metadata', async () => {
      const read = (sql) => database.query(sql).then(([rows]) => rows);
      const records = await read('SELECT * FROM meetings ORDER BY id');
      const metadata = await read('SELECT name FROM SequelizeMeta ORDER BY name');
      const definition = await read('SHOW CREATE TABLE meetings');
      assert(records.length > 0 && metadata.some(({ name }) => name === migration));
      const rollback = spawnSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'),
        'db:migrate:undo', '--env', 'runtime', '--name', migration], { encoding: 'utf8' });
      assert.equal(rollback.status, 1);
      assert.match(rollback.stderr, /Cannot remove recorded meetings/);
      assert.deepEqual(await read('SELECT * FROM meetings ORDER BY id'), records);
      assert.deepEqual(await read('SELECT name FROM SequelizeMeta ORDER BY name'), metadata);
      assert.deepEqual(await read('SHOW CREATE TABLE meetings'), definition);
    });

    await t.test('GET meeting lists apply ownership before counting, filtering and paging', async () => {
      async function signIn(actor) {
        const response = await fetch(`${origin}/api/auth/login`, {
          method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: actor.email, password }), signal: AbortSignal.timeout(8000),
        });
        assert.equal(response.status, 200);
        const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
        assert(cookie);
        return cookie;
      }

      async function list(cookie, query = '') {
        const response = await fetch(`${origin}/api/meetings${query}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(8000) });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        return response.json();
      }

      // Separate participants keep the API paging fixture independent of earlier workflow tests.
      const owner = await account('list-owner', 'student');
      const peer = await account('list-peer', 'student');
      const assignee = await account('list-assignee', 'advisor');
      const otherAssignee = await account('list-other-assignee', 'advisor');
      const shared = await project(owner, assignee);
      const ownerOnly = await project(owner, otherAssignee);
      const assigneeOnly = await project(peer, assignee);
      const hidden = await project(peer, otherAssignee);
      const early = await Meeting.create({ projectId: shared.id, ...slot(3) });
      const tied = { startsAt: new Date('2035-03-05T12:00:00.123+03:00'), endsAt: at(5, 10) };
      const latest = await Meeting.create({ projectId: shared.id, ...tied });
      const completion = await Meeting.create({ projectId: shared.id, ...slot(4), status: 'completed', outcome: 'Sonuç kaydedildi.' });
      const higherId = await Meeting.create({ projectId: shared.id, ...tied, requestNote: 'Tez taslağı' });
      const ownerMeeting = await Meeting.create({ projectId: ownerOnly.id, ...slot(6), status: 'cancelled' });
      const advisorMeeting = await Meeting.create({ projectId: assigneeOnly.id, ...slot(6), status: 'approved' });
      await Meeting.create({ projectId: hidden.id, ...slot(7), status: 'rejected', decisionNote: 'Başka projeye ait gerekçe' });

      const ownerCookie = await signIn(owner);
      const assigneeCookie = await signIn(assignee);
      const ownerList = await list(ownerCookie);
      const assigneeList = await list(assigneeCookie);
      assert.deepEqual(ownerList.meta, { page: 1, pageSize: 10, total: 5 });
      assert.deepEqual(assigneeList.meta, ownerList.meta);
      assert.deepEqual(ownerList.data.map(({ id }) => id), [ownerMeeting.id, higherId.id, latest.id, completion.id, early.id]);
      assert.deepEqual(assigneeList.data.map(({ id }) => id), [advisorMeeting.id, higherId.id, latest.id, completion.id, early.id]);

      const row = ownerList.data[1];
      assert.deepEqual(Object.keys(row).sort(), ['id', 'projectId', 'startsAt', 'endsAt', 'status', 'requestNote', 'decisionNote', 'outcome', 'createdAt', 'updatedAt', 'project'].sort());
      assert.deepEqual(row.project, { id: shared.id, title: shared.title });
      assert.equal(row.startsAt, '2035-03-05T09:00:00.123Z');
      assert.equal(row.requestNote, 'Tez taslağı');
      assert.equal(ownerList.data[3].outcome, completion.outcome);

      for (const cookie of [ownerCookie, assigneeCookie]) {
        const filter = `?projectId=${shared.id}&status=pending&pageSize=1`;
        for (const [index, expected] of [higherId, latest, early, null].entries()) {
          const page = index + 1;
          const result = await list(cookie, `${filter}&page=${page}`);
          assert.deepEqual(result.meta, { page, pageSize: 1, total: 3 });
          assert.deepEqual(result.data.map(({ id }) => id), expected ? [expected.id] : []);
        }
        const hiddenResult = await list(cookie, `?projectId=${hidden.id}`);
        const missingResult = await list(cookie, '?projectId=4294967295');
        assert.deepEqual(hiddenResult, { data: [], meta: { page: 1, pageSize: 10, total: 0 } });
        assert.deepEqual(hiddenResult, missingResult);
      }

      const unauthorized = await fetch(`${origin}/api/meetings`, { signal: AbortSignal.timeout(8000) });
      assert.equal(unauthorized.status, 401);
      const invalid = await fetch(`${origin}/api/meetings?status=pending&status=approved`, {
        headers: { Cookie: ownerCookie }, signal: AbortSignal.timeout(8000),
      });
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
    });
  } finally {
    await database.close();
  }
});
