const { QueryTypes, Transaction } = require('sequelize');
const { HttpError } = require('../errors/http-error');
const { notificationTypes } = require('../models/notification');

function publicNotification(row) {
  const { id, type, createdAt, readAt, projectId, meetingId, feedbackId, projectTitle } = row;
  const item = { id, createdAt, readAt };
  if (!projectId || (type.startsWith('meeting_') && !meetingId) || (type === 'feedback_created' && !feedbackId)) {
    return { ...item, type: 'unavailable', target: null };
  }
  const resource = type.startsWith('meeting_') ? { kind: 'meeting', meetingId }
    : type === 'feedback_created' ? { kind: 'feedback', feedbackId } : { kind: 'project' };
  return { ...item, type, target: { ...resource, projectId, projectTitle } };
}

function createNotificationService({ Notification, User }, { now = () => new Date() } = {}) {
  const database = Notification.sequelize;

  async function publish(type, { actorId, recipientId, projectId, meetingId = null, feedbackId = null }, transaction) {
    if (actorId === recipientId) return;
    if (!transaction || !projectId || !recipientId || !notificationTypes.includes(type) ||
      type.startsWith('meeting_') !== Boolean(meetingId) || (type === 'feedback_created') !== Boolean(feedbackId)) {
      throw new Error('Invalid notification event.');
    }
    // Take the recipient lock before inserting any index entry, including when a bulk read is in flight.
    await User.findByPk(recipientId, { attributes: ['id'], transaction, lock: transaction.LOCK.SHARE });
    await Notification.create({ type, recipientId, projectId, meetingId, feedbackId }, { transaction });
  }

  async function list({ id, role }, { status, page, pageSize, includePreview }) {
    const filter = status === 'read' ? 'AND n.read_at IS NOT NULL' : status === 'unread' ? 'AND n.read_at IS NULL' : '';
    const scope = role === 'student' ? 'p.student_id' : 'p.advisor_id';
    const where = 'WHERE n.recipient_id = $id';
    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true }, async (transaction) => {
      const [{ allTotal, unreadTotal }] = await database.query(`SELECT COUNT(*) AS allTotal,
        COUNT(CASE WHEN n.read_at IS NULL THEN 1 END) AS unreadTotal FROM notifications n ${where}`, {
        bind: { id }, type: QueryTypes.SELECT, transaction,
      });
      const read = (condition, limit, offset) => database.query(`SELECT n.id, n.type, n.created_at AS createdAt, n.read_at AS readAt,
          p.id AS projectId, p.title AS projectTitle, m.id AS meetingId, f.id AS feedbackId
          FROM notifications n LEFT JOIN projects p ON p.id = n.project_id AND ${scope} = $id
          LEFT JOIN meetings m ON m.id = n.meeting_id AND m.project_id = p.id
          LEFT JOIN feedback f ON f.id = n.feedback_id AND f.project_id = p.id
          ${where} ${condition} ORDER BY n.created_at DESC, n.id DESC LIMIT $limit OFFSET $offset`, {
          bind: { id, limit, offset }, type: QueryTypes.SELECT, transaction,
      });
      const data = (await read(filter, pageSize, (page - 1) * pageSize)).map(publicNotification);
      const total = status === 'unread' ? unreadTotal : status === 'read' ? allTotal - unreadTotal : allTotal;
      const result = { data, meta: { page, pageSize, total, unreadTotal } };
      if (includePreview) result.preview = (await read('', 4, 0)).map(publicNotification);
      return result;
    });
  }

  function unreadCount(recipientId) {
    return Notification.count({ where: { recipientId, readAt: null } });
  }

  async function markRead(recipientId, notificationId) {
    const where = { id: notificationId, recipientId };
    const [updated] = await Notification.update({ readAt: now() }, { where: { ...where, readAt: null } });
    if (!updated && !(await Notification.findOne({ attributes: ['id'], where }))) {
      throw new HttpError(404, 'NOTIFICATION_NOT_FOUND', 'Bildirim bulunamadı.');
    }
  }

  function markAllRead(recipientId) {
    return database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      // FK checks on notification inserts share this row. New inserts wait until this update commits.
      await User.findByPk(recipientId, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });
      const [updated] = await Notification.update({ readAt: now() }, { where: { recipientId, readAt: null }, transaction });
      return updated;
    });
  }

  return { publish, list, unreadCount, markRead, markAllRead };
}

module.exports = { createNotificationService };
