const { Transaction } = require('sequelize');
const { HttpError } = require('../errors/http-error');
const { readFeedbackInput } = require('../validation/feedback.validation');
const { lockProjectParticipants } = require('./project-participants');

const feedbackFields = ['id', 'projectId', 'advisorId', 'body', 'createdAt'];

function requireRole(actor, roles) {
  if (!roles.includes(actor?.role)) throw new HttpError(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok.');
}

function projectNotFound() {
  return new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.');
}

function createFeedbackService({ Feedback, Project, User, notifications }) {
  const database = Feedback.sequelize;

  async function create(actor, projectId, input, { requestKey } = {}) {
    requireRole(actor, ['advisor']);
    const body = readFeedbackInput(input);

    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      const project = await Project.findOne({
        where: { id: projectId, advisorId: actor.id }, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!project) throw projectNotFound();
      if (requestKey) {
        const existing = await Feedback.findOne({
          attributes: feedbackFields, where: { projectId: project.id, advisorId: actor.id, requestKey },
          transaction, raw: true,
        });
        if (existing) {
          if (existing.body !== body) {
            throw new HttpError(409, 'FEEDBACK_REQUEST_CONFLICT', 'İşlem anahtarı farklı bir geri bildirimde kullanıldı.');
          }
          return existing;
        }
      }
      if (project.status !== 'active') {
        throw new HttpError(409, 'INVALID_PROJECT_STATE', 'Geri bildirim yalnız etkin projeye yazılabilir.');
      }

      // Explicit participant locks follow the shared order before the insert performs its FK checks.
      await lockProjectParticipants(User, project, transaction, transaction.LOCK.SHARE);
      const entry = await Feedback.create({ projectId: project.id, advisorId: actor.id, body, requestKey }, { transaction });
      await notifications?.publish('feedback_created', {
        projectId: project.id, feedbackId: entry.id, actorId: actor.id, recipientId: project.studentId,
      }, transaction);
      return Object.fromEntries(feedbackFields.map((field) => [field, entry[field]]));
    });
  }

  async function list(actor, projectId, { page = 1, pageSize = 10 } = {}) {
    requireRole(actor, ['student', 'advisor']);
    const ownership = actor.role === 'student' ? { studentId: actor.id } : { advisorId: actor.id };
    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction) => {
      const project = await Project.findOne({ attributes: ['id'], where: { id: projectId, ...ownership }, transaction });
      if (!project) throw projectNotFound();
      const { rows, count } = await Feedback.findAndCountAll({
        attributes: feedbackFields, where: { projectId: project.id }, order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: pageSize, offset: (page - 1) * pageSize, transaction, raw: true,
      });
      return { data: rows, meta: { page, pageSize, total: count } };
    });
  }

  return { create, list };
}

module.exports = { createFeedbackService };
