const { DataTypes } = require('sequelize');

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
      if (typeof value !== 'string'
        || !/[^\p{White_Space}\uFEFF]/u.test(value)
        || Array.from(value).length > maxLength) {
        throw new Error(`Expected non-blank text of at most ${maxLength} characters.`);
      }
    },
  };
}

function defineProject(database, User) {
  const types = ['thesis', 'graduation_project'];
  const statuses = ['pending', 'active', 'rejected', 'completed'];
  const participantId = {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    validate: { validateInteger, min: 1, max: 4294967295 },
  };

  const Project = database.define('Project', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    studentId: { ...participantId },
    advisorId: { ...participantId },
    title: { type: DataTypes.STRING(200), allowNull: false, validate: validateText(200) },
    description: { type: DataTypes.TEXT, allowNull: false, validate: validateText(5000) },
    type: { type: DataTypes.STRING(32), allowNull: false, validate: validateCode(types) },
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'pending',
      validate: validateCode(statuses),
    },
    progress: {
      type: DataTypes.TINYINT.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      validate: { validateInteger, min: 0, max: 100 },
    },
    decisionNote: { type: DataTypes.STRING(2000), allowNull: true, validate: validateText(2000) },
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
