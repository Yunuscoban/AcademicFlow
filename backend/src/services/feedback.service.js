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

function createFeedbackService({ Feedback, Project, User }) {
  const database = Feedback.sequelize;

  async function create(actor, projectId, input) {
    requireRole(actor, ['advisor']);
    const body = readFeedbackInput(input);

    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      const project = await Project.findOne({
        where: { id: projectId, advisorId: actor.id }, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!project) throw projectNotFound();
      if (project.status !== 'active') {
        throw new HttpError(409, 'INVALID_PROJECT_STATE', 'Geri bildirim yalnız etkin projeye yazılabilir.');
      }

      // Explicit participant locks follow the shared order before the insert performs its FK checks.
      await lockProjectParticipants(User, project, transaction, transaction.LOCK.SHARE);
      const entry = await Feedback.create({ projectId: project.id, advisorId: actor.id, body }, { transaction });
      return Object.fromEntries(feedbackFields.map((field) => [field, entry[field]]));
    });
  }

  async function list(actor, projectId) {
    requireRole(actor, ['student', 'advisor']);
    const ownership = actor.role === 'student' ? { studentId: actor.id } : { advisorId: actor.id };
    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction) => {
      const project = await Project.findOne({ attributes: ['id'], where: { id: projectId, ...ownership }, transaction });
      if (!project) throw projectNotFound();
      return Feedback.findAll({
        attributes: feedbackFields, where: { projectId: project.id }, order: [['createdAt', 'DESC'], ['id', 'DESC']],
        transaction, raw: true,
      });
    });
  }

  return { create, list };
}

module.exports = { createFeedbackService };
