// Keep the canonical MySQL 8.4 definition for recovery if DDL commits before SequelizeMeta.
const definition = [
  'CREATE TABLE `notifications` (',
  '  `id` int unsigned NOT NULL AUTO_INCREMENT,',
  '  `recipient_id` int unsigned NOT NULL,',
  "  `type` enum('project_submitted','project_resubmitted','project_assigned','project_approved','project_rejected','project_progress_changed','project_completed','meeting_requested','meeting_approved','meeting_rejected','meeting_cancelled','meeting_completed','feedback_created') CHARACTER SET ascii COLLATE ascii_bin NOT NULL,",
  '  `project_id` int unsigned DEFAULT NULL,',
  '  `meeting_id` int unsigned DEFAULT NULL,',
  '  `feedback_id` int unsigned DEFAULT NULL,',
  '  `created_at` datetime(3) NOT NULL,',
  '  `read_at` datetime(3) DEFAULT NULL,',
  '  PRIMARY KEY (`id`),',
  '  KEY `notifications_history_idx` (`recipient_id`,`created_at`,`id`),',
  '  KEY `notifications_read_idx` (`recipient_id`,`read_at`,`created_at`,`id`),',
  '  KEY `notifications_project_idx` (`project_id`),',
  '  KEY `notifications_meeting_idx` (`meeting_id`),',
  '  KEY `notifications_feedback_idx` (`feedback_id`),',
  '  CONSTRAINT `notifications_feedback_fk` FOREIGN KEY (`feedback_id`) REFERENCES `feedback` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,',
  '  CONSTRAINT `notifications_meeting_fk` FOREIGN KEY (`meeting_id`) REFERENCES `meetings` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,',
  '  CONSTRAINT `notifications_project_fk` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,',
  '  CONSTRAINT `notifications_recipient_fk` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT',
  ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci',
].join('\n');

async function inspect(queryInterface) {
  try {
    const [[row]] = await queryInterface.sequelize.query('SHOW CREATE TABLE `notifications`');
    const schema = row['Create Table'].replace(/(\n\) ENGINE=InnoDB) AUTO_INCREMENT=\d+(?= DEFAULT CHARSET=)/, '$1');
    if (schema !== definition) throw new Error('Incompatible notifications table. Review the schema before continuing.');
    return true;
  } catch (error) {
    if (error.parent?.code === 'ER_NO_SUCH_TABLE') return false;
    throw error;
  }
}

module.exports = {
  async up(queryInterface) {
    if (!(await inspect(queryInterface))) await queryInterface.sequelize.query(definition);
  },

  async down(queryInterface) {
    if (!(await inspect(queryInterface))) return;
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      await session.query('LOCK TABLES `notifications` WRITE');
      const [rows] = await session.query('SELECT 1 FROM `notifications` LIMIT 1');
      if (rows.length) throw new Error('Cannot remove recorded notifications. Use a forward migration.');
      await session.query('DROP TABLE `notifications`');
    } finally {
      await manager.destroyConnection(connection);
    }
  },
};
