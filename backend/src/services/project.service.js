const { createHash } = require('node:crypto');
const { Op, QueryTypes, Transaction, col, fn, literal, where } = require('sequelize');
const { HttpError } = require('../errors/http-error');
const { openMeetingStatuses } = require('../validation/meeting.validation');
const { maxRevision } = require('../validation/project.validation');
const { lockProjectParticipants } = require('./project-participants');

const participantIncludes = [
  { association: 'student', attributes: ['id', 'fullName', 'role'] },
  { association: 'advisor', attributes: ['id', 'fullName', 'role'] },
];
const editableStatuses = ['pending', 'rejected'];
const trackingStates = { approve: 'pending', reject: 'pending', update_progress: 'active', complete: 'active' };
const trackingEvents = {
  approve: 'project_approved', reject: 'project_rejected', update_progress: 'project_progress_changed', complete: 'project_completed',
};
const submissionFields = ['title', 'description', 'type', 'studentId', 'advisorId'];

function projectScope({ id, role }) {
  return role === 'student' ? { studentId: id } : { advisorId: id };
}

function projectNotFound() {
  return new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.');
}

function invalidParticipants() {
  return new HttpError(400, 'INVALID_PROJECT_PARTICIPANTS', 'Geçerli bir öğrenci ve danışman seçilmelidir.');
}

function requireStatus(project, allowed) {
  if (!allowed.includes(project.status)) {
    throw new HttpError(409, 'INVALID_PROJECT_STATE', 'Projenin mevcut durumu bu işleme izin vermiyor.');
  }
}

function advanceRevision(project) {
  if (project.revision >= maxRevision) {
    throw new HttpError(409, 'PROJECT_REVISION_LIMIT', 'Proje revizyon sınırına ulaştı.');
  }
  project.revision += 1;
}

function advanceChangedRevision(project) {
  if (submissionFields.some((field) => project.changed(field))) advanceRevision(project);
}

function publicParticipant({ id, fullName, role }) {
  return { id, fullName, role };
}

function publicProject(project, student, advisor) {
  return {
    id: project.id,
    studentId: project.studentId,
    advisorId: project.advisorId,
    title: project.title,
    description: project.description,
    type: project.type,
    status: project.status,
    progress: project.progress,
    revision: project.revision,
    decisionNote: project.decisionNote ?? null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    student,
    advisor,
  };
}

function createProjectService(Project, User, Meeting, Feedback, notifications) {
  const database = Project.sequelize;

  async function listAdvisors() {
    return User.findAll({
      where: { role: 'advisor' }, attributes: ['id', 'fullName'], order: [['fullName', 'ASC'], ['id', 'ASC']], raw: true,
    });
  }

  async function listStudents(advisorId) {
    return database.query(`
      SELECT u.id, u.full_name AS fullName
      FROM users AS u
      WHERE u.role = 'student' AND EXISTS (
        SELECT 1 FROM projects AS p
        WHERE p.student_id = u.id AND p.advisor_id = $advisorId AND p.status IN ('active', 'completed')
      )
      ORDER BY u.full_name ASC, u.id ASC
    `, { bind: { advisorId }, type: QueryTypes.SELECT });
  }

  function withParticipants(project) {
    return publicProject(project, publicParticipant(project.student), publicParticipant(project.advisor));
  }

  async function list(actor, { q, type, status, page, pageSize }) {
    const filters = projectScope(actor);
    if (type) filters.type = type;
    if (status) filters.status = status;
    if (q) filters[Op.and] = where(fn('LOCATE', literal('$titleQuery'), col('Project.title')), { [Op.gt]: 0 });

    const result = await database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      (transaction) => Project.findAndCountAll({
        where: filters,
        include: participantIncludes,
        bind: q ? { titleQuery: q } : undefined,
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: pageSize,
        offset: (page - 1) * pageSize,
        transaction,
      }));

    return { data: result.rows.map(withParticipants), meta: { page, pageSize, total: result.count } };
  }

  async function find(actor, id) {
    const project = await Project.findOne({ where: { id, ...projectScope(actor) }, include: participantIncludes });
    if (!project) throw projectNotFound();
    return withParticipants(project);
  }

  function change(actor, id, applyChange) {
    return database.transaction(async (transaction) => {
      const project = await Project.findOne({
        where: { id, ...projectScope(actor) }, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!project) throw projectNotFound();
      return applyChange(project, transaction);
    });
  }

  async function requireNoMeetings(project, transaction, statuses) {
    const where = { projectId: project.id, ...(statuses && { status: statuses }) };
    const meeting = await Meeting.findOne({ attributes: ['id'], where, transaction, lock: transaction.LOCK.UPDATE });
    if (meeting) {
      if (statuses) throw new HttpError(409, 'PROJECT_HAS_OPEN_MEETINGS', 'Projenin açık görüşmeleri var.');
      throw new HttpError(409, 'PROJECT_HAS_MEETINGS', 'Projenin görüşme geçmişi var.');
    }
  }

  async function requireNoProjectHistory(project, transaction) {
    await requireNoMeetings(project, transaction);
    const entry = await Feedback.findOne({
      attributes: ['id'], where: { projectId: project.id }, transaction, lock: transaction.LOCK.UPDATE,
    });
    if (entry) throw new HttpError(409, 'PROJECT_HAS_FEEDBACK', 'Projenin geri bildirim geçmişi var.');
  }

  async function save(project, transaction) {
    await project.save({ transaction });
    await project.reload({ include: participantIncludes, transaction });
    return withParticipants(project);
  }

  async function saveWithParticipants(project, transaction, lockedParticipants) {
    const fields = project.isNewRecord ? undefined : project.changed() || [];
    await project.validate({ fields });
    const { student, advisor } = lockedParticipants ?? await lockProjectParticipants(User, project, transaction, transaction.LOCK.SHARE);
    if (student?.role !== 'student' || advisor?.role !== 'advisor') throw invalidParticipants();
    if (fields?.some((field) => field === 'studentId' || field === 'advisorId')) {
      await requireNoProjectHistory(project, transaction);
    }
    await project.save({ transaction, validate: false });
    return publicProject(project, publicParticipant(student), publicParticipant(advisor));
  }

  function saveAssignment(project, transaction, lockedParticipants) {
    if (project.studentId === project.advisorId) throw invalidParticipants();
    return saveWithParticipants(project, transaction, lockedParticipants);
  }

  async function submitApplication(project, transaction, lockedParticipants) {
    const saved = await saveAssignment(project, transaction, lockedParticipants);
    await notifications?.publish('project_submitted', {
      projectId: saved.id, actorId: saved.studentId, recipientId: saved.advisorId,
    }, transaction);
    return saved;
  }

  async function create({ studentId, advisorId, title, description, type, submissionKey }) {
    const project = Project.build({ studentId, advisorId, title, description, type });
    if (!submissionKey) return database.transaction((transaction) => submitApplication(project, transaction));

    const requestHash = createHash('sha256').update(JSON.stringify([advisorId, title, description, type])).digest('hex');
    return database.transaction(async (transaction) => {
      const bind = { studentId, submissionKey, requestHash };
      // The ledger's student foreign key also locks users. Lock both participants first in ID order.
      const participants = await lockProjectParticipants(User, project, transaction, transaction.LOCK.SHARE);
      // The upsert holds the composite primary-key lock through commit or rollback.
      await database.query(`
        INSERT INTO project_submissions (student_id, operation_key, request_hash)
        VALUES ($studentId, $submissionKey, $requestHash)
        ON DUPLICATE KEY UPDATE request_hash = request_hash
      `, { bind, transaction });
      const [submission] = await database.query(`
        SELECT request_hash AS requestHash, project_id AS projectId FROM project_submissions
        WHERE student_id = $studentId AND operation_key = $submissionKey FOR UPDATE
      `, { bind, transaction, type: QueryTypes.SELECT });
      if (submission.requestHash !== requestHash) {
        throw new HttpError(409, 'PROJECT_SUBMISSION_CONFLICT', 'İşlem anahtarı farklı bir başvuruda kullanıldı.');
      }
      if (submission.projectId !== null) {
        const saved = await Project.findOne({
          where: { id: submission.projectId, studentId }, include: participantIncludes, transaction,
        });
        if (!saved) throw new HttpError(410, 'PROJECT_SUBMISSION_GONE', 'Bu işlemle oluşturulan proje artık erişilebilir değil.');
        return withParticipants(saved);
      }

      const saved = await submitApplication(project, transaction, participants);
      await database.query(`
        UPDATE project_submissions SET project_id = $projectId WHERE student_id = $studentId AND operation_key = $submissionKey
      `, { bind: { ...bind, projectId: saved.id }, transaction });
      await project.reload({ transaction });
      return publicProject(project, saved.student, saved.advisor);
    });
  }

  async function updateParticipants(projectId, changes, { transaction } = {}) {
    async function update(activeTransaction) {
      const project = await Project.findByPk(projectId, { transaction: activeTransaction, lock: activeTransaction.LOCK.UPDATE });
      if (!project) throw projectNotFound();

      for (const field of ['studentId', 'advisorId']) {
        if (Object.hasOwn(changes, field)) project.set(field, changes[field]);
      }
      const notifyAssignment = project.changed('advisorId') && project.status === 'pending';
      advanceChangedRevision(project);
      const saved = await saveWithParticipants(project, activeTransaction);
      if (notifyAssignment) {
        await notifications?.publish('project_assigned', { projectId, recipientId: saved.advisorId }, activeTransaction);
      }
      return saved;
    }

    return transaction ? update(transaction) : database.transaction(update);
  }

  function edit(actor, id, { action, ...fields }) {
    return change(actor, id, async (project, transaction) => {
      if (action === 'resubmit') {
        requireStatus(project, ['rejected']);
        project.set({ advisorId: fields.advisorId, status: 'pending', progress: 0, decisionNote: null });
        advanceRevision(project);
        const saved = await saveAssignment(project, transaction);
        await notifications?.publish('project_resubmitted', { projectId: id, actorId: actor.id, recipientId: saved.advisorId }, transaction);
        return saved;
      }

      const assignsAdvisor = Object.hasOwn(fields, 'advisorId');
      requireStatus(project, assignsAdvisor ? ['pending'] : editableStatuses);
      project.set(fields);
      const advisorChanged = project.changed('advisorId');
      advanceChangedRevision(project);
      const saved = await (assignsAdvisor ? saveAssignment(project, transaction) : save(project, transaction));
      if (advisorChanged) {
        await notifications?.publish('project_assigned', { projectId: id, actorId: actor.id, recipientId: saved.advisorId }, transaction);
      }
      return saved;
    });
  }

  function remove(actor, id) {
    return change(actor, id, async (project, transaction) => {
      requireStatus(project, editableStatuses);
      await requireNoProjectHistory(project, transaction);
      await project.destroy({ transaction });
    });
  }

  function updateTracking(actor, id, { action, progress, decisionNote, expectedRevision }) {
    return change(actor, id, async (project, transaction) => {
      if ((action === 'approve' || action === 'reject') && project.revision !== expectedRevision) {
        throw new HttpError(409, 'PROJECT_REVISION_CONFLICT', 'Başvuru değişti. Güncel projeyi inceleyip tekrar deneyin.');
      }
      requireStatus(project, [trackingStates[action]]);
      const shouldNotify = action !== 'update_progress' || project.progress !== progress;
      if (notifications && action === 'complete') {
        await lockProjectParticipants(User, project, transaction, transaction.LOCK.SHARE);
      }
      switch (action) {
        case 'approve': project.set({ status: 'active', decisionNote }); break;
        case 'reject': project.set({ status: 'rejected', decisionNote }); break;
        case 'update_progress': project.set({ progress }); break;
        case 'complete':
          await requireNoMeetings(project, transaction, openMeetingStatuses);
          project.set({ status: 'completed', progress: 100 });
          break;
      }
      const saved = await save(project, transaction);
      if (shouldNotify) {
        await notifications?.publish(trackingEvents[action], { projectId: id, actorId: actor.id, recipientId: saved.studentId }, transaction);
      }
      return saved;
    });
  }

  return { create, updateParticipants, listAdvisors, listStudents, list, find, edit, remove, updateTracking };
}

module.exports = { createProjectService };
