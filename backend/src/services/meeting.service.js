const { Op, Transaction } = require('sequelize');
const { HttpError } = require('../errors/http-error');
const { isMeetingDate, isMeetingNote, readMeetingInput, readMeetingStatus, invalidMeetingInput } = require('../validation/meeting.validation');
const { lockProjectParticipants } = require('./project-participants');

const listAttributes = ['id', 'projectId', 'startsAt', 'endsAt', 'status', 'requestNote', 'decisionNote', 'outcome', 'createdAt', 'updatedAt'];
const statusEvents = { approve: 'meeting_approved', reject: 'meeting_rejected', cancel: 'meeting_cancelled', complete: 'meeting_completed' };

function publicMeeting(meeting) {
  return Object.fromEntries(listAttributes.map((attribute) => [attribute, meeting[attribute] ?? null]));
}

function projectOwnership(actor) {
  return actor.role === 'student' ? { studentId: actor.id } : { advisorId: actor.id };
}

function notFound() {
  return new HttpError(404, 'MEETING_NOT_FOUND', 'Görüşme bulunamadı.');
}

function requireRole(actor, roles) {
  if (!roles.includes(actor.role)) throw new HttpError(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok.');
}

function requireState(allowed) {
  if (!allowed) throw new HttpError(409, 'INVALID_MEETING_STATE', 'Görüşmenin mevcut durumu bu işleme izin vermiyor.');
}

function requireFuture(startsAt, currentTime) {
  if (startsAt <= currentTime) throw new HttpError(409, 'MEETING_START_PASSED', 'Görüşmenin başlangıç zamanı gelecekte olmalıdır.');
}

function requireActiveProject(project) {
  if (project.status !== 'active') {
    throw new HttpError(409, 'INVALID_PROJECT_STATE', 'Görüşme yalnız etkin bir projede planlanabilir.');
  }
}

function requireNote(note) {
  if (!isMeetingNote(note)) throw new HttpError(400, 'VALIDATION_ERROR', 'Görüşme notu geçersiz.');
}

function createMeetingService({ Meeting, Project, User, notifications }, { now = () => new Date() } = {}) {
  const database = Meeting.sequelize;
  const isolation = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

  async function list(actor, { projectId, status, page, pageSize }) {
    requireRole(actor, ['student', 'advisor']);
    const where = {};
    if (projectId !== undefined) where.projectId = projectId;
    if (status !== undefined) where.status = status;

    const { rows, count } = await database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      (transaction) => Meeting.findAndCountAll({
        attributes: listAttributes,
        where,
        include: [{ association: 'project', attributes: ['id', 'title'], required: true, where: projectOwnership(actor) }],
        order: [['startsAt', 'DESC'], ['id', 'DESC']],
        limit: pageSize,
        offset: (page - 1) * pageSize,
        transaction,
      }));
    return { data: rows, meta: { page, pageSize, total: count } };
  }

  async function lockProject(actor, projectId, transaction) {
    const project = await Project.findOne({ where: { id: projectId, ...projectOwnership(actor) }, transaction, lock: transaction.LOCK.UPDATE });
    if (!project) return null;

    // All writes lock the project, then its two participants in ascending ID order.
    await lockProjectParticipants(User, project, transaction, transaction.LOCK.UPDATE);
    return project;
  }

  async function requireAvailable(project, { startsAt, endsAt }, transaction) {
    // A fresh, non-locking read avoids grabbing another project's lock while holding these participant locks.
    const overlap = await Meeting.findOne({
      attributes: ['id'], transaction,
      where: { status: 'approved', startsAt: { [Op.lt]: endsAt }, endsAt: { [Op.gt]: startsAt } },
      include: [{
        association: 'project', attributes: [], required: true,
        where: { [Op.or]: [{ studentId: project.studentId }, { advisorId: project.advisorId }] },
      }],
    });
    if (overlap) throw new HttpError(409, 'MEETING_TIME_CONFLICT', 'Öğrenci veya danışmanın bu aralıkta onaylanmış bir görüşmesi var.');
  }

  async function request(actor, projectId, input, { requestKey } = {}) {
    const { startsAt, endsAt, requestNote = null } = readMeetingInput(input);
    requireRole(actor, ['student']);
    if (!isMeetingDate(startsAt) || !isMeetingDate(endsAt) || startsAt >= endsAt) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Görüşme zaman aralığı geçersiz.');
    }
    if (requestNote !== null) requireNote(requestNote);
    return database.transaction(isolation, async (transaction) => {
      const project = await lockProject(actor, projectId, transaction);
      if (!project) throw new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.');
      if (requestKey !== undefined) {
        // The project lock serializes retries. The original request fields stay fixed after creation.
        const existing = await Meeting.findOne({ where: { projectId: project.id, requestKey }, transaction });
        if (existing) {
          if (existing.startsAt.getTime() !== startsAt.getTime() || existing.endsAt.getTime() !== endsAt.getTime()
            || existing.requestNote !== requestNote) {
            throw new HttpError(409, 'MEETING_REQUEST_CONFLICT', 'İşlem anahtarı farklı bir görüşme talebinde kullanıldı.');
          }
          return existing;
        }
      }
      requireActiveProject(project);
      requireFuture(startsAt, now());
      await requireAvailable(project, { startsAt, endsAt }, transaction);
      requireFuture(startsAt, now());
      const meeting = await Meeting.create({ projectId: project.id, startsAt, endsAt, requestNote, requestKey }, { transaction });
      await notifications?.publish('meeting_requested', {
        projectId: project.id, meetingId: meeting.id, actorId: actor.id, recipientId: project.advisorId,
      }, transaction);
      return meeting;
    });
  }

  async function updateStatus(actor, meetingId, input) {
    const { action, decisionNote, outcome } = readMeetingStatus(input);
    requireRole(actor, action === 'cancel' ? ['student', 'advisor'] : ['advisor']);
    if (action === 'cancel' && actor.role === 'student' && Object.hasOwn(input, 'decisionNote')) throw invalidMeetingInput();
    return database.transaction(isolation, async (transaction) => {
      const location = await Meeting.findByPk(meetingId, { attributes: ['projectId'], transaction });
      if (!location) throw notFound();
      const project = await lockProject(actor, location.projectId, transaction);
      if (!project) throw notFound();
      const meeting = await Meeting.findOne({
        where: { id: meetingId, projectId: project.id }, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!meeting) throw notFound();

      const time = now();
      switch (action) {
        case 'approve':
          requireState(meeting.status === 'pending');
          requireActiveProject(project);
          requireFuture(meeting.startsAt, time);
          await requireAvailable(project, meeting, transaction);
          requireFuture(meeting.startsAt, now());
          meeting.status = 'approved';
          break;
        case 'reject':
          requireState(meeting.status === 'pending');
          requireNote(decisionNote);
          meeting.set({ status: 'rejected', decisionNote });
          break;
        case 'cancel':
          if (actor.role === 'student') {
            requireState(meeting.status === 'pending' || (meeting.status === 'approved' && time < meeting.startsAt));
          } else {
            requireState(meeting.status === 'approved');
            // A reason records the advisor's declaration that the meeting did not take place.
            requireNote(decisionNote);
            meeting.decisionNote = decisionNote;
          }
          meeting.status = 'cancelled';
          break;
        case 'complete':
          requireState(meeting.status === 'approved' && time > meeting.endsAt);
          requireNote(outcome);
          meeting.set({ status: 'completed', outcome });
          break;
      }
      await meeting.save({ transaction });
      await notifications?.publish(statusEvents[action], {
        projectId: project.id, meetingId, actorId: actor.id,
        recipientId: actor.role === 'student' ? project.advisorId : project.studentId,
      }, transaction);
      return meeting;
    });
  }

  return { list, request, updateStatus };
}

module.exports = { createMeetingService, publicMeeting };
