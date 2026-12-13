const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const schema = 'academicflow_auth_test';
const migration = '20261210000200-create-feedback.js';
const keysMigration = '20261211000100-add-feedback-request-key.js';
const mysqlError = (errno) => (error) => error?.parent?.errno === errno;

test('feedback service and history on isolated MySQL', { timeout: 30000 }, async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === schema
    && process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user',
  'Feedback tests require the isolated Compose database.');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineMeeting } = require('./src/models/meeting');
  const { defineFeedback } = require('./src/models/feedback');
  const { createFeedbackService } = require('./src/services/feedback.service');
  const { createProjectService } = require('./src/services/project.service');
  const database = createDatabase();

  try {
    const [[actual]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(actual.name, schema);
    const User = defineUser(database);
    const Project = defineProject(database, User);
    const Meeting = defineMeeting(database, Project);
    const Feedback = defineFeedback(database, Project, User);
    const feedback = createFeedbackService({ Feedback, Project, User });
    const projects = createProjectService(Project, User, Meeting, Feedback);
    const account = (name, role) => User.create({
      fullName: name, email: `feedback-${name}@example.test`, role, passwordHash: 'isolated-model-fixture',
    });
    const student = await account('student', 'student');
    const otherStudent = await account('other-student', 'student');
    const advisor = await account('advisor', 'advisor');
    const otherAdvisor = await account('other-advisor', 'advisor');
    const project = (status = 'active') => Project.create({
      studentId: student.id, advisorId: advisor.id, title: 'Geri bildirimli tez',
      description: 'Araştırma planı', type: 'thesis', status,
    });
    const body = ' Kaynakları gözden geçirelim.\nÖlçüm 📚 ve e\u0301 örnekleri. ';
    const write = (item, actor = advisor) => feedback.create(actor, item.id, { body });
    const read = async (actor, projectId) => (await feedback.list(actor, projectId)).data;
    const complete = (item) => projects.updateTracking(advisor, item.id, { action: 'complete' });
    const indexFields = (index) => index.fields.map(({ attribute }) => attribute);

    // Pause one operation while it owns the project lock, then start the competing lock query.
    async function compete(model, hook, first, second) {
      const held = Promise.withResolvers();
      const release = Promise.withResolvers();
      const contender = Promise.withResolvers();
      const hookName = 'feedback-transaction-order';
      model.addHook(hook, hookName, async () => {
        held.resolve();
        await release.promise;
      });
      const firstOutcome = Promise.allSettled([first()]);
      try {
        await Promise.race([held.promise, firstOutcome.then(() => assert.fail('First operation did not take its lock.'))]);
        Project.addHook('beforeFind', hookName, (options) => {
          if (options.lock) contender.resolve();
        });
        const secondOutcome = Promise.allSettled([second()]);
        await Promise.race([contender.promise, secondOutcome.then(() => assert.fail('Second operation did not try to lock the project.'))]);
        release.resolve();
        return (await Promise.all([firstOutcome, secondOutcome])).flat();
      } finally {
        release.resolve();
        model.removeHook(hook, hookName);
        Project.removeHook('beforeFind', hookName);
      }
    }

    function expectRejected(outcome, code) {
      assert.equal(outcome.status, 'rejected');
      assert.equal(outcome.reason.code, code);
    }

    await t.test('writes the verified advisor, preserves Unicode and returns only safe fields', async () => {
      const item = await project();
      const first = await write(item);
      const second = await write(item);
      assert.notEqual(first.id, second.id);
      const tie = new Date('2035-03-02T09:00:00.123Z');
      await Feedback.update({ createdAt: tie }, { where: { projectId: item.id } });
      assert.deepEqual(await read(student, item.id), [
        { ...second, createdAt: tie }, { ...first, createdAt: tie },
      ]);
      assert.deepEqual(await read(advisor, item.id), await read(student, item.id));
      assert.equal(first.body, body);
      assert.equal(first.advisorId, advisor.id);
      assert.equal(first.projectId, item.id);
      const associated = await Feedback.findByPk(first.id, { include: ['advisor', 'project'] });
      assert.equal(associated.project.id, item.id);
      assert.deepEqual(associated.advisor.toJSON(), { id: advisor.id, fullName: advisor.fullName, role: 'advisor' });
      assert.equal((await item.getFeedback()).length, 2);
      const [[stored]] = await database.query(
        "SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS value FROM feedback WHERE id = $id",
        { bind: { id: first.id } });
      assert.equal(stored.value, '2035-03-02 09:00:00.123000');
    });

    await t.test('applies role, owner and state checks and preserves completed history', async () => {
      const item = await project();
      await assert.rejects(write(item, student), { status: 403 });
      await assert.rejects(write(item, otherAdvisor), { status: 404 });
      await assert.rejects(feedback.list(otherStudent, item.id), { status: 404 });
      await assert.rejects(feedback.list(otherAdvisor, item.id), { status: 404 });
      await assert.rejects(feedback.list({ id: advisor.id, role: 'unknown' }, item.id), { status: 403 });
      await assert.rejects(feedback.list(student, 4294967295), { status: 404 });
      await assert.rejects(feedback.create(advisor, item.id, { body, advisorId: otherAdvisor.id }), { status: 400 });
      await assert.rejects(feedback.create(advisor, item.id, { body: '\u200b\u2800' }), { status: 400 });
      const pending = await project('pending');
      await assert.rejects(write(pending), { code: 'INVALID_PROJECT_STATE' });
      assert.deepEqual(await read(student, pending.id), []);
      const entry = await write(item);
      assert.equal((await complete(item)).status, 'completed');
      await assert.rejects(write(item), { code: 'INVALID_PROJECT_STATE' });
      assert.deepEqual((await read(student, item.id)).map(({ id }) => id), [entry.id]);
      assert.deepEqual((await read(advisor, item.id)).map(({ id }) => id), [entry.id]);
    });

    await t.test('round-trips Unicode across runtime versions and enforces the UTF-8 TEXT limit', async () => {
      const item = await project();
      const texts = ['\u{1FAEA}', '\u{1FAE9}', 'e\u0301', 'اَلْعَرَبِيَّةُ', '繁體中文', '👩‍💻', '😀'.repeat(16383) + 'abc'];
      for (const body of texts) {
        const record = await feedback.create(advisor, item.id, { body });
        assert.equal(record.body, body);
        assert.equal((await Feedback.findByPk(record.id)).body, body);
        const [[stored]] = await database.query('SELECT LENGTH(body) AS bytes FROM feedback WHERE id = $id',
          { bind: { id: record.id } });
        assert.equal(Number(stored.bytes), Buffer.byteLength(body, 'utf8'));
      }
      for (const body of ['', '\t \n', '\0\u200b\u0301\u2800', '\uD800', '😀'.repeat(16384)]) {
        await assert.rejects(feedback.create(advisor, item.id, { body }), { code: 'VALIDATION_ERROR' });
      }
      assert.equal(await Feedback.count({ where: { projectId: item.id } }), texts.length);
    });

    await t.test('enforces restrictive foreign keys, TEXT storage limits and chronological indexes in MySQL', async () => {
      const item = await project();
      const original = await write(item);
      const query = database.getQueryInterface();
      const indexes = await query.showIndex('feedback');
      assert.deepEqual(indexFields(indexes.find(({ name }) => name === 'feedback_project_created_idx')),
        ['project_id', 'created_at', 'id']);
      const row = { project_id: item.id, advisor_id: advisor.id, body, created_at: '2035-03-02 09:00:00.123' };
      const insert = (changes) => query.bulkInsert('feedback', [{ ...row, ...changes }]);
      await assert.rejects(insert({ body: '' }), mysqlError(3819));
      await assert.rejects(insert({ body: null }), mysqlError(1048));
      await assert.rejects(insert({ body: '😀'.repeat(16384) }), mysqlError(1406));
      for (const changes of [{ project_id: 4294967295 }, { advisor_id: 4294967295 },
        { advisor_id: student.id }, { advisor_id: otherAdvisor.id }]) {
        await assert.rejects(insert(changes), mysqlError(1452));
      }
      await assert.rejects(item.destroy(), mysqlError(1451));
      await assert.rejects(Project.update({ advisorId: otherAdvisor.id }, { where: { id: item.id } }), mysqlError(1451));
      // An imported pending project can still carry old feedback. The service must preserve that history.
      await item.update({ status: 'pending' });
      await assert.rejects(projects.remove(student, item.id), { code: 'PROJECT_HAS_FEEDBACK' });
      await assert.rejects(projects.edit(student, item.id, { advisorId: otherAdvisor.id }), { code: 'PROJECT_HAS_FEEDBACK' });
      assert.equal((await read(student, item.id))[0].id, original.id);
    });

    await t.test('serializes feedback and project completion in both lock orders', async () => {
      const writesFirst = await project();
      const [newEntry, finished] = await compete(Feedback, 'beforeCreate', () => write(writesFirst), () => complete(writesFirst));
      assert.equal(newEntry.status, 'fulfilled');
      assert.equal(finished.value.status, 'completed');
      assert.equal((await read(student, writesFirst.id))[0].id, newEntry.value.id);

      const completesFirst = await project();
      const [completed, denied] = await compete(Project, 'beforeUpdate', () => complete(completesFirst), () => write(completesFirst));
      assert.equal(completed.value.status, 'completed');
      expectRejected(denied, 'INVALID_PROJECT_STATE');
      assert.deepEqual(await read(student, completesFirst.id), []);
    });

    await t.test('serializes feedback and deletion and respects editable project states', async () => {
      const active = await project();
      const [recorded, rejected] = await compete(Feedback, 'beforeCreate', () => write(active), () => projects.remove(student, active.id));
      assert.equal(recorded.status, 'fulfilled');
      expectRejected(rejected, 'INVALID_PROJECT_STATE');
      assert.equal((await read(student, active.id))[0].id, recorded.value.id);

      const pending = await project('pending');
      const [deleted, missing] = await compete(Project, 'beforeDestroy', () => projects.remove(student, pending.id), () => write(pending));
      assert.equal(deleted.status, 'fulfilled');
      expectRejected(missing, 'PROJECT_NOT_FOUND');
      assert.equal(await Feedback.count({ where: { projectId: pending.id } }), 0);
    });

    await t.test('serializes feedback and participant updates in both lock orders', async () => {
      const one = await project();
      const [recorded, guard] = await compete(Feedback, 'beforeCreate', () => write(one),
        () => projects.updateParticipants(one.id, { studentId: otherStudent.id, advisorId: otherAdvisor.id }));
      assert.equal(recorded.status, 'fulfilled');
      expectRejected(guard, 'PROJECT_HAS_FEEDBACK');
      assert.equal((await one.reload()).studentId, student.id);
      assert.equal(one.advisorId, advisor.id);

      const two = await project();
      const [assigned, oldAuthor] = await compete(Project, 'beforeUpdate',
        () => projects.updateParticipants(two.id, { studentId: otherStudent.id, advisorId: otherAdvisor.id }), () => write(two));
      assert.equal(assigned.value.studentId, otherStudent.id);
      assert.equal(assigned.value.advisorId, otherAdvisor.id);
      expectRejected(oldAuthor, 'PROJECT_NOT_FOUND');
      const newEntry = await write(two, otherAdvisor);
      assert.equal((await read(otherStudent, two.id))[0].id, newEntry.id);
      await assert.rejects(feedback.list(student, two.id), { status: 404 });
    });

    async function snapshot() {
      const [feedbackRows] = await database.query('SELECT * FROM feedback ORDER BY id');
      const [metadata] = await database.query('SELECT name FROM SequelizeMeta ORDER BY name');
      const [schema] = await database.query('SHOW CREATE TABLE feedback');
      const [projects] = await database.query('SHOW CREATE TABLE projects');
      return { feedbackRows, metadata, schema, projects };
    }
    const cli = require.resolve('sequelize-cli/lib/sequelize');
    const runMigration = (...args) => spawnSync(process.execPath, [cli, ...args, '--env', 'runtime'], { encoding: 'utf8' });

    // These guarded scenarios exercise the original migration at its historical schema version.
    const undoKeys = runMigration('db:migrate:undo', '--name', keysMigration);
    assert.equal(undoKeys.status, 0, undoKeys.stderr || undoKeys.stdout);

    await t.test('retries after table creation without changing feedback records and rejects schema drift', async () => {
      const before = await snapshot();
      assert(before.feedbackRows.length > 0 && before.metadata.some(({ name }) => name === migration));
      // Simulate the gap between CREATE TABLE and Sequelize CLI recording the migration.
      const forget = () => database.query('DELETE FROM SequelizeMeta WHERE name = $migration', { bind: { migration } });
      await forget();
      const interrupted = await snapshot();
      assert.deepEqual(interrupted.metadata, before.metadata.filter(({ name }) => name !== migration));
      const retry = () => spawnSync(process.execPath, [cli, 'db:migrate', '--env', 'runtime', '--to', migration], { encoding: 'utf8' });
      const recovered = retry();
      assert.equal(recovered.status, 0, recovered.stderr || recovered.stdout);
      assert.deepEqual(await snapshot(), before);
      await forget();

      for (const [change, restore] of [
        ['MODIFY COLUMN body MEDIUMTEXT NOT NULL',
          'MODIFY COLUMN body TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL'],
        ['ALTER INDEX feedback_project_created_idx INVISIBLE', 'ALTER INDEX feedback_project_created_idx VISIBLE'],
        ['ALTER CHECK feedback_body_chk NOT ENFORCED', 'ALTER CHECK feedback_body_chk ENFORCED'],
        ['DROP FOREIGN KEY feedback_advisor_fk',
          'ADD CONSTRAINT feedback_advisor_fk FOREIGN KEY (advisor_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT'],
      ]) {
        await database.query(`ALTER TABLE feedback ${change}`);
        const drift = await snapshot();
        const rejected = retry();
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /Incompatible feedback table/);
        assert.deepEqual(await snapshot(), drift);
        await database.query(`ALTER TABLE feedback ${restore}`);
      }
      const result = retry();
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('refuses populated rollback before changing records, indexes or migration metadata', async () => {
      const before = await snapshot();
      assert(before.feedbackRows.length > 0 && before.metadata.some(({ name }) => name === migration));
      const result = spawnSync(process.execPath, [cli, 'db:migrate:undo', '--env', 'runtime', '--name', migration], { encoding: 'utf8' });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Cannot remove recorded feedback/);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('adds opaque keys to existing feedback without altering the original data', async () => {
      const before = await snapshot();
      assert(before.feedbackRows.length > 0 && !before.metadata.some(({ name }) => name === keysMigration));
      const upgrade = runMigration('db:migrate', '--to', keysMigration);
      assert.equal(upgrade.status, 0, upgrade.stderr || upgrade.stdout);
      const after = await snapshot();
      assert.deepEqual(after.feedbackRows, before.feedbackRows.map((row) => ({ ...row, request_key: null })));
      assert.deepEqual(after.metadata.map(({ name }) => name), [...before.metadata.map(({ name }) => name), keysMigration].sort());
      assert.deepEqual(after.projects, before.projects);
    });
  } finally {
    await database.close();
  }
});
