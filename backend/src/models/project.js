const { DataTypes } = require('sequelize');
const { projectTypes, projectStatuses, textLimits, maxId, maxRevision, isProjectText } = require('../validation/project.validation');

function validateInteger(value) {
  if (!Number.isInteger(value)) throw new Error('Expected an integer.');
}

function validateCode(acceptedValues) {
  return {
    projectCode(value) {
      if (!acceptedValues.includes(value)) throw new Error('Unsupported project value.');
    },
  };
}

function validateText(maxLength) {
  return {
    projectText(value) {
      if (value === null || value === undefined) return;
      if (!isProjectText(value, maxLength)) {
        throw new Error(`Expected non-blank text of at most ${maxLength} characters.`);
      }
    },
  };
}

function defineProject(database, User) {
  const participantId = {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    validate: { validateInteger, min: 1, max: maxId },
  };

  const Project = database.define('Project', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    studentId: { ...participantId },
    advisorId: { ...participantId },
    title: { type: DataTypes.STRING(textLimits.title), allowNull: false, validate: validateText(textLimits.title) },
    description: { type: DataTypes.TEXT, allowNull: false, validate: validateText(textLimits.description) },
    type: { type: DataTypes.STRING(32), allowNull: false, validate: validateCode(projectTypes) },
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'pending',
      validate: validateCode(projectStatuses),
    },
    progress: {
      type: DataTypes.TINYINT.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      validate: { validateInteger, min: 0, max: 100 },
    },
    revision: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
      validate: { validateInteger, min: 1, max: maxRevision },
    },
    decisionNote: {
      type: DataTypes.STRING(textLimits.decisionNote), allowNull: true, validate: validateText(textLimits.decisionNote),
    },
  }, {
    tableName: 'projects',
    underscored: true,
    validate: {
      distinctParticipants() {
        // Bulk updates validate only the supplied values. SQL checks the complete row.
        if (this.studentId != null && this.studentId === this.advisorId) {
          throw new Error('Project participants must be different users.');
        }
      },
    },
    hooks: {
      beforeBulkCreate(_projects, options) {
        options.validate = true;
      },
    },
  });

  const Participant = User.scope('projectParticipant');
  const foreignKeyActions = { onDelete: 'RESTRICT', onUpdate: 'RESTRICT' };
  Project.belongsTo(Participant, { as: 'student', foreignKey: 'studentId', ...foreignKeyActions });
  Project.belongsTo(Participant, { as: 'advisor', foreignKey: 'advisorId', ...foreignKeyActions });
  return Project;
}

module.exports = { defineProject };
