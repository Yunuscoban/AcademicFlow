const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');

const testDatabase = 'academicflow_auth_test';
const usersMigration = '20261205000100-create-users.js';
const projectsMigration = '20261206000100-create-projects.js';
const integrityMigration = '20261206000200-enforce-project-integrity.js';
const revisionMigration = '20261207000100-add-project-revision.js';
const submissionsMigration = '20261208000100-create-project-submissions.js';
const meetingsMigration = '20261208000200-create-meetings.js';
const meetingKeysMigration = '20261210000100-add-meeting-request-key.js';
const feedbackMigration = '20261210000200-create-feedback.js';
const feedbackKeysMigration = '20261211000100-add-feedback-request-key.js';
const notificationsMigration = '20261213000100-create-notifications.js';
const studentEmail = 'project-student@example.test';
const advisorEmail = 'project-advisor@example.test';

function migrationArgs(command, option, migration) {
  const cli = require.resolve('sequelize-cli/lib/sequelize');
  return [cli, command, '--env', 'runtime', option, migration];
}

function migrate(command, option, migration) {
  execFileSync(process.execPath, migrationArgs(command, option, migration), { stdio: 'inherit' });
}

async function assertMigrations(database, projectsApplied, integrityApplied = projectsApplied, revisionApplied = false) {
  const [rows] = await database.query('SELECT name FROM SequelizeMeta');
  const names = rows.map(({ name }) => name);
  assert(names.includes(usersMigration));
  assert.equal(names.includes(projectsMigration), projectsApplied);
  assert.equal(names.includes(integrityMigration), integrityApplied);
  assert.equal(names.includes(revisionMigration), revisionApplied);
}

const mysqlError = (errno) => (error) => error?.parent?.errno === errno;

async function verifyMigrationCycle(t, database, User, Project, Meeting, Feedback) {
  const { createProjectService } = require('./src/services/project.service');
  const queryInterface = database.getQueryInterface();
  const service = createProjectService(Project, User, Meeting, Feedback);

  assert.deepEqual(await queryInterface.showAllTables(), []);
  await t.test('installs the complete schema and rolls back the empty notifications migration in a clean database', async () => {
    migrate('db:migrate', '--to', notificationsMigration);
    await assertMigrations(database, true, true, true);
    assert.equal(await Meeting.count(), 0);
    assert.equal(await Feedback.count(), 0);
    assert.equal(await Project.count(), 0);
    assert.equal(await User.count(), 0);
    assert((await queryInterface.describeTable('meetings')).request_key);
    assert((await queryInterface.describeTable('feedback')).request_key);
    assert((await queryInterface.describeTable('notifications')).read_at);
    for (const name of [notificationsMigration, feedbackKeysMigration, feedbackMigration, meetingKeysMigration, meetingsMigration, submissionsMigration, revisionMigration, integrityMigration, projectsMigration]) {
      migrate('db:migrate:undo', '--name', name);
    }
  });

  await t.test('cycles revision up, down and up in a clean empty schema', async () => {
    migrate('db:migrate', '--to', revisionMigration);
    await assertMigrations(database, true, true, true);
    assert.equal(await Project.count(), 0);
    assert.equal(await User.count(), 0);

    migrate('db:migrate:undo', '--name', revisionMigration);
    await assertMigrations(database, true);
    assert.equal((await queryInterface.describeTable('projects')).revision, undefined);

    migrate('db:migrate', '--to', revisionMigration);
    await assertMigrations(database, true, true, true);
    assert.equal(Number((await queryInterface.describeTable('projects')).revision.defaultValue), 1);
    assert.equal(await Project.count(), 0);

    migrate('db:migrate:undo', '--name', revisionMigration);
    migrate('db:migrate:undo', '--name', integrityMigration);
    migrate('db:migrate:undo', '--name', projectsMigration);
  });
  await assertMigrations(database, false);
  assert.equal(await User.count(), 0);

  const passwordHash = await require('bcrypt').hash(randomBytes(32).toString('hex'), 12);
  const student = await User.create({ fullName: 'Project Student', email: studentEmail, role: 'student', passwordHash });
  const advisor = await User.create({ fullName: 'Project Advisor', email: advisorEmail, role: 'advisor', passwordHash });
  const input = {
    studentId: student.id, advisorId: advisor.id,
    title: 'Academic project', description: 'Project scope and milestones', type: 'thesis',
  };
  const row = {
    student_id: student.id, advisor_id: advisor.id,
    title: 'Direct database insert', description: input.description, type: 'graduation_project',
    created_at: new Date(), updated_at: new Date(),
  };
  const insert = (values) => queryInterface.bulkInsert('projects', [{ ...row, ...values }]);

  migrate('db:migrate', '--to', projectsMigration);
  await assertMigrations(database, true, false);
  assert.equal(await Project.count(), 0);
  const legacyId = await insert({ title: 'Existing project' });

  await t.test('rejects an inconsistent legacy row and upgrades after explicit repair', async () => {
    const badId = await insert({ student_id: advisor.id, advisor_id: student.id });
    const result = spawnSync(process.execPath, migrationArgs('db:migrate', '--to', integrityMigration), {
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /foreign key constraint fails/i);
    await assertMigrations(database, true, false);
    assert.equal(await Project.count(), 2);
    await Project.update({ studentId: student.id, advisorId: advisor.id }, { where: { id: badId } });

    migrate('db:migrate', '--to', integrityMigration);
    await assertMigrations(database, true);
    assert.equal(await Project.count(), 2);
    assert.equal((await Project.findByPk(legacyId, { attributes: ['title'] })).title, 'Existing project');
    assert.equal((await Project.findByPk(badId, { attributes: ['advisorId'] })).advisorId, advisor.id);
  });
  await assertMigrations(database, true);

  await t.test('upgrades populated projects and refuses to remove their revision column or migration record', async () => {
    const readProjects = () => database.query('SELECT id, student_id, advisor_id, title, description, type, status, progress, decision_note, created_at, updated_at FROM projects ORDER BY id');
    const [projectsBefore] = await readProjects();
    const usersBefore = await User.findAll({ order: [['id', 'ASC']], raw: true });
    assert.equal(projectsBefore.length, 2);
    assert.equal((await queryInterface.describeTable('projects')).revision, undefined);

    migrate('db:migrate', '--to', revisionMigration);
    await assertMigrations(database, true, true, true);
    assert.equal(await Project.count({ where: { revision: 1 } }), projectsBefore.length);
    await database.query('UPDATE projects SET revision = 4 WHERE id = ?', { replacements: [legacyId] });
    assert.equal((await Project.findByPk(legacyId)).revision, 4);

    const [projectsWithRevisions] = await database.query('SELECT * FROM projects ORDER BY id');
    const [metadataBefore] = await database.query('SELECT name FROM SequelizeMeta ORDER BY name');
    const [schemaBefore] = await database.query('SHOW CREATE TABLE projects');
    const result = spawnSync(process.execPath, migrationArgs('db:migrate:undo', '--name', revisionMigration), { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot remove project revisions while projects exist/);

    await assertMigrations(database, true, true, true);
    assert.deepEqual((await readProjects())[0], projectsBefore);
    assert.deepEqual((await database.query('SELECT * FROM projects ORDER BY id'))[0], projectsWithRevisions);
    assert.deepEqual((await database.query('SELECT name FROM SequelizeMeta ORDER BY name'))[0], metadataBefore);
    assert.deepEqual((await database.query('SHOW CREATE TABLE projects'))[0], schemaBefore);
    assert.deepEqual(await User.findAll({ order: [['id', 'ASC']], raw: true }), usersBefore);
  });

  await t.test('adds the submission ledger to populated projects and cycles it while empty', async () => {
    const readProjects = async () => (await database.query('SELECT * FROM projects ORDER BY id'))[0];
    const before = await readProjects();
    const users = await User.findAll({ order: [['id', 'ASC']], raw: true });
    assert(before.length > 0);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      migrate('db:migrate', '--to', submissionsMigration);
      const indexes = await queryInterface.showIndex('project_submissions');
      assert.deepEqual(indexes.find(({ primary }) => primary).fields.map(({ attribute }) => attribute), ['student_id', 'operation_key']);
      assert.equal((await database.query('SELECT * FROM project_submissions'))[0].length, 0);
      assert.deepEqual(await readProjects(), before);
      assert.deepEqual(await User.findAll({ order: [['id', 'ASC']], raw: true }), users);
      migrate('db:migrate:undo', '--name', submissionsMigration);
      assert(!(await queryInterface.showAllTables()).includes('project_submissions'));
    }
  });

  await t.test('upgrades populated projects to meetings and reapplies the empty migration', async () => {
    const read = () => database.query('SELECT * FROM projects ORDER BY id').then(([rows]) => rows);
    const projectsBefore = await read();
    const usersBefore = await User.findAll({ order: [['id', 'ASC']], raw: true });
    assert(projectsBefore.length > 0 && usersBefore.length > 0);
    migrate('db:migrate', '--to', meetingsMigration);
    assert.equal(await Meeting.count(), 0);
    migrate('db:migrate:undo', '--name', meetingsMigration);
    assert(!(await queryInterface.showAllTables()).includes('meetings'));
    migrate('db:migrate', '--to', meetingsMigration);
    assert.equal(await Meeting.count(), 0);
    assert.deepEqual(await read(), projectsBefore);
    assert.deepEqual(await User.findAll({ order: [['id', 'ASC']], raw: true }), usersBefore);
  });

  await t.test('adds request keys without changing existing meeting records', async () => {
    const date = '2035-03-02 09:00:00.001';
    const id = await queryInterface.bulkInsert('meetings', [{
      project_id: legacyId, starts_at: date, ends_at: '2035-03-02 10:00:00.001', created_at: date, updated_at: date,
      request_note: 'Önceki görüşme',
    }]);
    const read = () => database.query('SELECT * FROM meetings WHERE id = $id', { bind: { id } }).then(([rows]) => rows[0]);
    const before = await read();
    assert.equal(before.request_note, 'Önceki görüşme');
    migrate('db:migrate', '--to', meetingKeysMigration);
    assert.deepEqual(await read(), { ...before, request_key: null });
    const indexes = await queryInterface.showIndex('meetings');
    const index = indexes.find(({ name }) => name === 'meetings_project_request_key_unique');
    assert(index?.unique);
    assert.deepEqual(index.fields.map(({ attribute }) => attribute), ['project_id', 'request_key']);
    migrate('db:migrate:undo', '--name', meetingKeysMigration);
    assert.deepEqual(await read(), before);
    migrate('db:migrate', '--to', meetingKeysMigration);
    assert.deepEqual(await read(), { ...before, request_key: null });
    await Meeting.destroy({ where: { id } });
  });

  await t.test('upgrades existing project and meeting records and reapplies the empty feedback migration', async () => {
    const meeting = await Meeting.create({
      projectId: legacyId, startsAt: new Date('2035-03-02T09:00:00Z'), endsAt: new Date('2035-03-02T10:00:00Z'),
    });
    const snapshots = () => Promise.all(['users', 'projects', 'meetings'].map((table) =>
      database.query(`SELECT * FROM ${table} ORDER BY id`).then(([rows]) => rows)));
    const before = await snapshots();
    // A differently defined index with the expected name cannot stand in for the parent key.
    await queryInterface.addIndex('projects', ['advisor_id', 'id'], { name: 'projects_id_advisor_unique' });
    const rejected = spawnSync(process.execPath, migrationArgs('db:migrate', '--to', feedbackMigration), { encoding: 'utf8' });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Incompatible projects_id_advisor_unique index/);
    assert(!(await queryInterface.showAllTables()).includes('feedback'));
    await queryInterface.removeIndex('projects', 'projects_id_advisor_unique');
    // The index can survive an interruption before CREATE TABLE.
    await queryInterface.addIndex('projects', ['id', 'advisor_id'], { name: 'projects_id_advisor_unique', unique: true });
    migrate('db:migrate', '--to', feedbackMigration);
    assert.equal(await Feedback.count(), 0);
    assert.deepEqual(await snapshots(), before);
    migrate('db:migrate:undo', '--name', feedbackMigration);
    assert(!(await queryInterface.showAllTables()).includes('feedback'));
    assert(!(await queryInterface.showIndex('projects')).some(({ name }) => name === 'projects_id_advisor_unique'));
    const [applied] = await database.query('SELECT name FROM SequelizeMeta');
    assert(!applied.some(({ name }) => name === feedbackMigration));
    migrate('db:migrate', '--to', feedbackMigration);
    assert.equal(await Feedback.count(), 0);
    assert.deepEqual(await snapshots(), before);
    await meeting.destroy();
  });

  await t.test('upgrades existing records and rejects incompatible notification schema recovery', async () => {
    migrate('db:migrate', '--to', feedbackKeysMigration);
    const meeting = await Meeting.create({ projectId: legacyId, startsAt: new Date('2035-03-03T09:00:00Z'), endsAt: new Date('2035-03-03T10:00:00Z') });
    const entry = await Feedback.create({ projectId: legacyId, advisorId: advisor.id, body: 'Prior feedback.' });
    const snapshots = () => Promise.all(['users', 'projects', 'meetings', 'feedback'].map((table) =>
      database.query(`SELECT * FROM ${table} ORDER BY id`).then(([rows]) => rows)));
    const before = await snapshots();
    migrate('db:migrate', '--to', notificationsMigration);
    assert.deepEqual(await snapshots(), before);
    assert.deepEqual((await database.query('SELECT * FROM notifications'))[0], []);
    const migration = require('./migrations/20261213000100-create-notifications');
    await database.query('ALTER TABLE notifications ALTER INDEX notifications_history_idx INVISIBLE');
    await assert.rejects(migration.up(queryInterface), /Incompatible notifications table/);
    await database.query('ALTER TABLE notifications ALTER INDEX notifications_history_idx VISIBLE');
    migrate('db:migrate:undo', '--name', notificationsMigration);
    await meeting.destroy();
    await entry.destroy();
    migrate('db:migrate:undo', '--name', feedbackKeysMigration);
  });

  await t.test('creates a project with safe student and advisor projections', async () => {
    const project = await service.create({ ...input, status: 'completed', progress: 100, decisionNote: 'Ignored' });
    assert.equal(project.status, 'pending');
    assert.equal(project.progress, 0);
    assert.equal(project.decisionNote, null);
    const saved = await Project.findByPk(project.id, { include: ['student', 'advisor'] });
    assert.equal(saved.decisionNote, null);
    assert(saved.createdAt instanceof Date && saved.updatedAt instanceof Date);

    const advisorSnapshot = { id: advisor.id, fullName: advisor.fullName, role: 'advisor' };
    const studentSnapshot = { id: student.id, fullName: student.fullName, role: 'student' };
    assert.deepEqual(project.student, studentSnapshot);
    assert.deepEqual(project.advisor, advisorSnapshot);
    assert.equal(Object.getPrototypeOf(project), Object.prototype);
    assert.deepEqual(saved.toJSON().student, studentSnapshot);
    assert.deepEqual(saved.toJSON().advisor, advisorSnapshot);
    assert.deepEqual((await saved.getAdvisor()).toJSON(), advisorSnapshot);

    await insert({});
    const direct = await Project.findOne({ where: { title: row.title } });
    assert.notEqual(direct.id, project.id);
    assert.equal(direct.type, 'graduation_project');
    assert.equal(direct.status, 'pending');
    assert.equal(direct.progress, 0);
    await assert.rejects(insert({ id: project.id }), mysqlError(1062));
  });

  await t.test('rejects missing users and incorrect roles without writing a project', async () => {
    const initialCount = await Project.count();
    const otherStudent = await User.create({
      fullName: 'Another Student', email: 'other-student@example.test', role: 'student', passwordHash,
    });
    const otherAdvisor = await User.create({
      fullName: 'Another Advisor', email: 'other-advisor@example.test', role: 'advisor', passwordHash,
    });
    for (const overrides of [
      { studentId: 4294967295 }, { advisorId: 4294967295 },
      { studentId: otherAdvisor.id }, { advisorId: otherStudent.id },
    ]) {
      await assert.rejects(service.create({ ...input, ...overrides }), { code: 'INVALID_PROJECT_PARTICIPANTS' });
    }
    assert.equal(await Project.count(), initialCount);
    assert.equal(await User.destroy({ where: { id: [otherStudent.id, otherAdvisor.id] } }), 2);
  });

  await t.test('enforces foreign keys and protects referenced users from deletion and ID changes', async () => {
    await assert.rejects(insert({ student_id: 4294967295 }), mysqlError(1452));
    await assert.rejects(insert({ advisor_id: 4294967295 }), mysqlError(1452));
    for (const user of [student, advisor]) {
      await assert.rejects(User.destroy({ where: { id: user.id } }), mysqlError(1451));
      await assert.rejects(database.query('UPDATE users SET id = ? WHERE id = ?', {
        replacements: [4294967295, user.id],
      }), mysqlError(1451));
    }
  });

  await t.test('direct and bulk model writes enforce roles and leave valid rows intact on failure', async () => {
    const initialCount = await Project.count();
    const anotherStudent = await User.create({ fullName: 'Unassigned Student', email: 'unassigned-student@example.test',
      role: 'student', passwordHash });
    await assert.rejects(Project.create({ ...input, studentId: advisor.id, advisorId: anotherStudent.id }), mysqlError(1452));
    await assert.rejects(Project.bulkCreate([input, { ...input, advisorId: anotherStudent.id }]), mysqlError(1452));
    await assert.rejects(Project.bulkCreate([{ ...input, advisorId: anotherStudent.id }], {
      hooks: false, validate: false,
    }), mysqlError(1452));
    await assert.rejects(insert({ advisor_id: anotherStudent.id }), mysqlError(1452));
    await assert.rejects(insert({ advisor_id: anotherStudent.id, advisor_role: 'student' }), mysqlError(3105));
    assert.equal(await Project.count(), initialCount);

    await assert.rejects(User.update({ role: 'advisor' }, { where: { id: student.id } }), mysqlError(1451));
    await assert.rejects(database.query('UPDATE users SET role = ? WHERE id = ?', {
      replacements: ['student', advisor.id],
    }), mysqlError(1451));
    assert.equal((await User.findByPk(student.id)).role, 'student');
    assert.equal((await User.findByPk(advisor.id)).role, 'advisor');
    await anotherStudent.update({ role: 'advisor' });
    assert.equal((await User.findByPk(anotherStudent.id)).role, 'advisor');
    await anotherStudent.destroy();
  });

  await t.test('keeps a valid partial update and checks participant changes against the stored row', async () => {
    const where = { id: legacyId };
    assert.deepEqual(await Project.update({ status: 'active' }, { where }), [1]);
    assert.deepEqual(await Project.update({ progress: 24 }, { where }), [1]);
    const saved = await Project.findByPk(legacyId);
    assert.equal(saved.status, 'active');
    assert.equal(saved.progress, 24);

    const replacement = await User.create({ fullName: 'Replacement Advisor', email: 'replacement-advisor@example.test',
      role: 'advisor', passwordHash });
    await assert.rejects(Project.update({ advisorId: student.id }, { where }), mysqlError(3819));
    await assert.rejects(Project.update({ studentId: replacement.id }, { where }), mysqlError(1452));
    await assert.rejects(service.updateParticipants(legacyId, { advisorId: student.id }), { name: 'SequelizeValidationError' });
    await assert.rejects(service.updateParticipants(legacyId, { studentId: replacement.id }), {
      code: 'INVALID_PROJECT_PARTICIPANTS',
    });
    const updated = await service.updateParticipants(legacyId, { advisorId: replacement.id });
    assert.equal(updated.student.id, student.id);
    assert.deepEqual(updated.advisor, { id: replacement.id, role: 'advisor', fullName: replacement.fullName });
    assert.equal(updated.progress, 24);
    assert.equal(updated.revision, saved.revision + 1);
    await assert.rejects(Project.update({ advisorId: student.id }, { where, hooks: false, validate: false }), mysqlError(3819));
    assert.equal((await Project.findByPk(legacyId)).advisorId, replacement.id);
    assert.deepEqual(await Project.update({ advisorId: advisor.id }, { where }), [1]);
    await replacement.destroy();
  });

  await t.test('serializes concurrent assignments and role changes in either transaction order', async () => {
    const candidate = await User.create({ fullName: 'Concurrent Advisor', email: 'concurrent-advisor@example.test',
      role: 'advisor', passwordHash });
    const changeRole = (options) => User.update({ role: 'student' }, { where: { id: candidate.id }, ...options });
    const assertWriteLockUnavailable = () => assert.rejects(database.transaction((transaction) => database.query(
      'SELECT id FROM users WHERE id = ? FOR UPDATE NOWAIT', { replacements: [candidate.id], transaction },
    )), mysqlError(3572));
    const settle = (operation) => operation.then(() => null, (error) => error);

    let competingRoleChange;
    await database.transaction(async (transaction) => {
      await service.updateParticipants(legacyId, { advisorId: candidate.id }, { transaction });
      await assertWriteLockUnavailable();
      competingRoleChange = settle(changeRole());
    });
    assert(mysqlError(1451)(await competingRoleChange));
    assert.equal((await Project.findByPk(legacyId)).advisorId, candidate.id);
    assert.equal((await User.findByPk(candidate.id)).role, 'advisor');
    await service.updateParticipants(legacyId, { advisorId: advisor.id });

    let competingAssignment;
    await database.transaction(async (transaction) => {
      await changeRole({ transaction });
      await assertWriteLockUnavailable();
      competingAssignment = settle(Project.create({ ...input, advisorId: candidate.id }));
    });
    assert(mysqlError(1452)(await competingAssignment));
    assert.equal(await Project.count({ where: { advisorId: candidate.id } }), 0);
    assert.equal((await User.findByPk(candidate.id)).role, 'student');
    await candidate.destroy();
  });

  await t.test('database rejects invalid codes and blank text and documents direct SQL number conversion', async () => {
    for (const field of ['student_id', 'advisor_id', 'title', 'description', 'type', 'status', 'progress']) {
      await assert.rejects(insert({ [field]: null }), mysqlError(1048));
    }
    await assert.rejects(insert({ advisor_id: student.id }), mysqlError(3819));
    for (const blank of [' ', '\t', '\n', '\t \r\n', '\u00a0', '\u0085', '\uFEFF']) {
      for (const field of ['title', 'description', 'decision_note']) {
        await assert.rejects(insert({ [field]: blank }), mysqlError(3819));
      }
    }
    await assert.rejects(insert({ title: 'ş'.repeat(201) }), mysqlError(1406));
    await assert.rejects(insert({ description: 'ş'.repeat(5001) }), mysqlError(3819));
    await assert.rejects(insert({ decision_note: 'ş'.repeat(2001) }), mysqlError(1406));
    const { type: _type, ...withoutType } = row;
    await assert.rejects(queryInterface.bulkInsert('projects', [withoutType]), mysqlError(1364));
    await database.transaction(async (transaction) => {
      const [[{ mode }]] = await database.query('SELECT @@SESSION.sql_mode AS mode', { transaction });
      await database.query("SET SESSION sql_mode = ''", { transaction });
      try {
        await assert.rejects(queryInterface.bulkInsert('projects', [withoutType], { transaction }), mysqlError(3819));
        const projectCount = await Project.count({ transaction });
        await queryInterface.bulkInsert('projects', [withoutType], { transaction, ignoreDuplicates: true });
        assert.equal(await Project.count({ transaction }), projectCount);
      } finally {
        await database.query('SET SESSION sql_mode = ?', { replacements: [mode], transaction });
      }
    });
    for (const type of ['other', 'THESIS', 1, '2', 'thesis ']) {
      await assert.rejects(insert({ type }), mysqlError(3819));
    }
    for (const status of ['other', 'ACTIVE', 2, '1', 'pending ']) {
      await assert.rejects(insert({ status }), mysqlError(3819));
    }
    await assert.rejects(insert({ progress: -1 }), mysqlError(1264));
    await assert.rejects(insert({ progress: 101 }), mysqlError(3819));
    const fractionalId = await insert({ progress: 1.5 });
    assert.equal((await Project.findByPk(fractionalId)).progress, 2);
    await assert.rejects(Project.create({ ...input, progress: 1.5 }), { name: 'SequelizeValidationError' });
    await assert.rejects(Project.update({ progress: 1.5 }, { where: { id: legacyId } }), {
      name: 'SequelizeValidationError',
    });
    await assert.rejects(Project.bulkCreate([{ ...input, progress: 1.5 }]), (error) =>
      error.errors?.some((item) => item.errors?.name === 'SequelizeValidationError'));
    await insert({ title: '🎓'.repeat(200), description: '🎓'.repeat(5000), decision_note: '🎓'.repeat(2000) });
    await insert({ status: 'completed', progress: 100 });
  });

  await t.test('defines indexes with the participant first and status second', async () => {
    const indexes = await queryInterface.showIndex('projects');
    for (const participant of ['student', 'advisor']) {
      const index = indexes.find(({ name }) => name === `projects_${participant}_status_idx`);
      assert.deepEqual(index?.fields.map(({ attribute }) => attribute), [`${participant}_id`, 'status']);
    }
  });

  await t.test('reverses and reapplies the integrity migration without losing projects or users', async () => {
    const projectCount = await Project.count();
    migrate('db:migrate:undo', '--name', integrityMigration);
    await assertMigrations(database, true, false, true);
    assert.equal((await queryInterface.describeTable('projects')).student_role, undefined);
    assert.equal(await Project.count(), projectCount);
    assert.equal(await User.count(), 2);
    migrate('db:migrate', '--to', integrityMigration);
    await assertMigrations(database, true, true, true);
    assert.equal(await Project.count(), projectCount);
    assert.equal((await Project.findByPk(legacyId)).progress, 24);
    assert.equal(await User.count(), 2);
  });

  await t.test('rolls back only the project migrations and preserves both users', async () => {
    // These are fixtures in the isolated Compose schema. Down refuses while any project remains.
    await Project.destroy({ where: {} });
    migrate('db:migrate:undo', '--name', feedbackMigration);
    migrate('db:migrate:undo', '--name', meetingKeysMigration);
    migrate('db:migrate:undo', '--name', meetingsMigration);
    migrate('db:migrate:undo', '--name', submissionsMigration);
    migrate('db:migrate:undo', '--name', revisionMigration);
    migrate('db:migrate:undo', '--name', integrityMigration);
    migrate('db:migrate:undo', '--name', projectsMigration);
    assert(!(await queryInterface.showAllTables()).includes('projects'));
    await assertMigrations(database, false);
    for (const account of [student, advisor]) {
      const stored = await User.scope('withPassword').findByPk(account.id);
      assert.equal(stored?.email, account.email);
      assert.equal(stored.role, account.role);
      assert(stored.passwordHash === passwordHash);
    }
  });
}

test('isolated MySQL project schema', async (t) => {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === testDatabase
    && process.env.DB_HOST === 'db' && process.env.DB_USER === 'academicflow_test_user',
    'Project tests require the isolated Compose database.');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const { defineProject } = require('./src/models/project');
  const { defineMeeting } = require('./src/models/meeting');
  const { defineFeedback } = require('./src/models/feedback');
  const database = createDatabase();
  try {
    const [[schema]] = await database.query('SELECT DATABASE() AS name');
    assert.equal(schema.name, testDatabase);
    const User = defineUser(database);
    const Project = defineProject(database, User);
    const Meeting = defineMeeting(database, Project);
    const Feedback = defineFeedback(database, Project, User);
    switch (process.argv[2]) {
      case 'migration-cycle':
        await verifyMigrationCycle(t, database, User, Project, Meeting, Feedback);
        break;
      case 'verify-upgrade':
        await assertMigrations(database, true, true, true);
        const [applied] = await database.query('SELECT name FROM SequelizeMeta');
        for (const migration of [submissionsMigration, meetingsMigration, meetingKeysMigration, feedbackMigration, feedbackKeysMigration, notificationsMigration]) {
          assert(applied.some(({ name }) => name === migration));
        }
        assert((await database.getQueryInterface().showAllTables()).includes('project_submissions'));
        assert.equal(await Meeting.count(), 0);
        assert.equal(await Feedback.count(), 0);
        assert.equal(await Project.count(), 0);
        assert.equal(await User.count({ where: { email: studentEmail, role: 'student' } }), 1);
        assert.equal(await User.count({ where: { email: advisorEmail, role: 'advisor' } }), 1);
        break;
      default:
        assert.fail('Unknown project test phase.');
    }
  } finally {
    await database.close();
  }
});
