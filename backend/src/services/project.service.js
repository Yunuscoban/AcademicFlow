const { HttpError } = require('../errors/http-error');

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
    decisionNote: project.decisionNote ?? null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    student,
    advisor,
  };
}

function createProjectService(Project, User) {
  const Participant = User.scope('projectParticipant');

  async function saveWithParticipants(project, transaction) {
    await project.validate();
    const rolesById = new Map([[project.studentId, 'student'], [project.advisorId, 'advisor']]);
    const participants = {};
    // Primary-key lookups acquire each shared lock in the same order across service writes.
    for (const id of [...rolesById.keys()].sort((left, right) => left - right)) {
      const role = rolesById.get(id);
      const user = await Participant.findByPk(id, { transaction, lock: transaction.LOCK.SHARE });
      if (user?.role !== role) {
        throw new HttpError(400, 'INVALID_PROJECT_PARTICIPANTS', 'Geçerli bir öğrenci ve danışman seçilmelidir.');
      }
      participants[role] = publicParticipant(user);
    }
    await project.save({ transaction, validate: false });
    return publicProject(project, participants.student, participants.advisor);
  }

  async function create({ studentId, advisorId, title, description, type }) {
    const project = Project.build({ studentId, advisorId, title, description, type });
    return Project.sequelize.transaction((transaction) => saveWithParticipants(project, transaction));
  }

  async function updateParticipants(projectId, changes, { transaction } = {}) {
    async function update(activeTransaction) {
      const project = await Project.findByPk(projectId, { transaction: activeTransaction, lock: activeTransaction.LOCK.UPDATE });
      if (!project) throw new HttpError(404, 'PROJECT_NOT_FOUND', 'Proje bulunamadı.');

      for (const field of ['studentId', 'advisorId']) {
        if (Object.hasOwn(changes, field)) project.set(field, changes[field]);
      }
      return saveWithParticipants(project, activeTransaction);
    }

    return transaction ? update(transaction) : Project.sequelize.transaction(update);
  }

  return { create, updateParticipants };
}

module.exports = { createProjectService };
