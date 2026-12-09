const { DataTypes } = require('sequelize');
const { meetingStatuses, isMeetingDate, isMeetingNote } = require('../validation/meeting.validation');
const { idempotencyKeyPattern } = require('../validation/idempotency-key.validation');
const { maxId } = require('../validation/project.validation');

function validateDate(value) {
  if (!isMeetingDate(value)) throw new Error('Expected a date within the MySQL DATETIME range.');
}

function validateNote(value) {
  if (value == null) return;
  if (!isMeetingNote(value)) throw new Error('Expected visible text within the MySQL TEXT limit.');
}

function defineMeeting(database, Project) {
  const date = { type: DataTypes.DATE(3), allowNull: false, validate: { validateDate } };
  const note = { type: DataTypes.TEXT, allowNull: true, validate: { validateNote } };
  const Meeting = database.define('Meeting', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    projectId: {
      type: DataTypes.INTEGER.UNSIGNED, allowNull: false, validate: { isInt: true, min: 1, max: maxId },
    },
    startsAt: { ...date },
    endsAt: { ...date },
    status: {
      type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending', validate: { isIn: [meetingStatuses] },
    },
    requestNote: { ...note },
    requestKey: { type: DataTypes.CHAR(32), allowNull: true, validate: { is: idempotencyKeyPattern } },
    decisionNote: { ...note },
    outcome: { ...note },
    createdAt: { type: DataTypes.DATE(3), allowNull: false },
    updatedAt: { type: DataTypes.DATE(3), allowNull: false },
  }, {
    tableName: 'meetings',
    underscored: true,
    validate: {
      meetingInterval() {
        if (this.startsAt >= this.endsAt) throw new Error('The meeting must end after it starts.');
      },
      requiredStatusNotes() {
        if (this.status === 'rejected' && !isMeetingNote(this.decisionNote)) throw new Error('A rejection needs a reason.');
        if (this.status === 'completed' && !isMeetingNote(this.outcome)) throw new Error('A completed meeting needs an outcome.');
      },
    },
  });

  const relationship = { foreignKey: 'projectId', onDelete: 'RESTRICT', onUpdate: 'RESTRICT' };
  Meeting.belongsTo(Project, { as: 'project', ...relationship });
  Project.hasMany(Meeting, { as: 'meetings', ...relationship });
  return Meeting;
}

module.exports = { defineMeeting };
