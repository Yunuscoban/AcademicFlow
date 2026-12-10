const { DataTypes } = require('sequelize');
const { isFeedbackBody } = require('../validation/feedback.validation');
const { idempotencyKeyPattern } = require('../validation/idempotency-key.validation');
const { maxId } = require('../validation/query.validation');

function defineFeedback(database, Project, User) {
  const foreignId = {
    type: DataTypes.INTEGER.UNSIGNED, allowNull: false, validate: { isInt: true, min: 1, max: maxId },
  };
  const Feedback = database.define('Feedback', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    projectId: { ...foreignId },
    advisorId: { ...foreignId },
    body: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: {
        visibleBody(value) {
          if (!isFeedbackBody(value)) throw new Error('Expected visible text within the MySQL TEXT limit.');
        },
      },
    },
    createdAt: { type: DataTypes.DATE(3), allowNull: false },
    requestKey: { type: DataTypes.CHAR(32), allowNull: true, validate: { is: idempotencyKeyPattern } },
  }, { tableName: 'feedback', underscored: true, updatedAt: false });

  // The migration defines the composite project/author key. Sequelize uses projectId for navigation.
  const project = { foreignKey: 'projectId', constraints: false };
  Feedback.belongsTo(Project, { as: 'project', ...project });
  Project.hasMany(Feedback, { as: 'feedback', ...project });
  Feedback.belongsTo(User.scope('projectParticipant'), {
    as: 'advisor', foreignKey: 'advisorId', onDelete: 'RESTRICT', onUpdate: 'RESTRICT',
  });
  return Feedback;
}

module.exports = { defineFeedback };
