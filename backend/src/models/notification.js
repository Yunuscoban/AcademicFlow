const { DataTypes } = require('sequelize');

const notificationTypes = [
  'project_submitted', 'project_resubmitted', 'project_assigned', 'project_approved', 'project_rejected',
  'project_progress_changed', 'project_completed', 'meeting_requested', 'meeting_approved', 'meeting_rejected',
  'meeting_cancelled', 'meeting_completed', 'feedback_created',
];

function defineNotification(database, { User, Project, Meeting, Feedback }) {
  const Notification = database.define('Notification', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    recipientId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    type: { type: DataTypes.ENUM(...notificationTypes), allowNull: false },
    projectId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    meetingId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    feedbackId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdAt: { type: DataTypes.DATE(3), allowNull: false },
    readAt: { type: DataTypes.DATE(3), allowNull: true },
  }, { tableName: 'notifications', underscored: true, updatedAt: false });

  Notification.belongsTo(User, { as: 'recipient', foreignKey: 'recipientId', onDelete: 'CASCADE', onUpdate: 'RESTRICT' });
  for (const [as, model] of [['project', Project], ['meeting', Meeting], ['feedback', Feedback]]) {
    Notification.belongsTo(model, { as, foreignKey: `${as}Id`, onDelete: 'SET NULL', onUpdate: 'RESTRICT' });
  }
  return Notification;
}

module.exports = { defineNotification, notificationTypes };
