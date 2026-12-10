const projectAuthorIndex = 'projects_id_advisor_unique';
// MySQL 8.4's SHOW CREATE TABLE format also makes this the expected recovery schema.
const feedbackTable = [
  'CREATE TABLE `feedback` (',
  '  `id` int unsigned NOT NULL AUTO_INCREMENT,',
  '  `project_id` int unsigned NOT NULL,',
  '  `advisor_id` int unsigned NOT NULL,',
  '  `body` text COLLATE utf8mb4_0900_as_ci NOT NULL,',
  '  `created_at` datetime(3) NOT NULL,',
  '  PRIMARY KEY (`id`),',
  '  KEY `feedback_project_created_idx` (`project_id`,`created_at`,`id`),',
  '  KEY `feedback_project_advisor_idx` (`project_id`,`advisor_id`),',
  '  KEY `feedback_advisor_idx` (`advisor_id`),',
  '  CONSTRAINT `feedback_advisor_fk` FOREIGN KEY (`advisor_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,',
  '  CONSTRAINT `feedback_project_advisor_fk` FOREIGN KEY (`project_id`, `advisor_id`) REFERENCES `projects` (`id`, `advisor_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,',
  '  CONSTRAINT `feedback_body_chk` CHECK ((length(`body`) > 0))',
  ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci',
].join('\n');

async function hasProjectAuthorIndex(queryInterface) {
  const [fields] = await queryInterface.sequelize.query(`
    SELECT COLUMN_NAME AS columnName, NON_UNIQUE AS nonUnique, SUB_PART AS prefixLength,
      INDEX_TYPE AS indexType, IS_VISIBLE AS visible, COLLATION AS sortDirection
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'projects' AND INDEX_NAME = :indexName
    ORDER BY SEQ_IN_INDEX
  `, { replacements: { indexName: projectAuthorIndex } });
  if (!fields.length) return false;
  if (fields.length !== 2 || !fields.every((field, index) =>
    field.columnName === ['id', 'advisor_id'][index] && Number(field.nonUnique) === 0 &&
    field.prefixLength === null && field.indexType === 'BTREE' && field.visible === 'YES' && field.sortDirection === 'A')) {
    throw new Error('Incompatible projects_id_advisor_unique index. Review the schema before continuing.');
  }
  return true;
}

async function existingFeedbackDefinition(queryInterface) {
  try {
    const [[definition]] = await queryInterface.sequelize.query('SHOW CREATE TABLE `feedback`');
    return definition['Create Table'] ?? '';
  } catch (error) {
    if (error.parent?.code === 'ER_NO_SUCH_TABLE') return null;
    throw error;
  }
}

module.exports = {
  async up(queryInterface) {
    const definition = await existingFeedbackDefinition(queryInterface);
    const hasParentIndex = await hasProjectAuthorIndex(queryInterface);
    if (definition !== null) {
      // The counter reflects data. MySQL may spell out the charset already implied by the body collation.
      const schema = definition
        .replace(/(\n\) ENGINE=InnoDB) AUTO_INCREMENT=\d+(?= DEFAULT CHARSET=)/, '$1')
        .replace('\n  `body` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL,',
          '\n  `body` text COLLATE utf8mb4_0900_as_ci NOT NULL,');
      if (!hasParentIndex || schema !== feedbackTable) {
        throw new Error('Incompatible feedback table. Review the schema before continuing.');
      }
      return;
    }

    // These DDL statements commit independently. The parent index may already exist on retry.
    if (!hasParentIndex) {
      await queryInterface.addIndex('projects', ['id', 'advisor_id'], { name: projectAuthorIndex, unique: true });
    }
    // Visibility uses Node's Unicode tables. MySQL only enforces nonempty UTF-8 TEXT.
    await queryInterface.sequelize.query(feedbackTable);
  },

  async down(queryInterface) {
    const hasParentIndex = await hasProjectAuthorIndex(queryInterface);
    if ((await queryInterface.showAllTables()).includes('feedback')) {
      const manager = queryInterface.sequelize.connectionManager;
      const connection = await manager.getConnection({ useMaster: true });
      try {
        const session = connection.promise();
        await session.query('LOCK TABLES `feedback` WRITE');
        const [rows] = await session.query('SELECT 1 FROM `feedback` LIMIT 1');
        if (rows.length) throw new Error('Cannot remove recorded feedback. Use a forward migration.');
        await session.query('DROP TABLE `feedback`');
      } finally {
        await manager.destroyConnection(connection);
      }
    }
    if (hasParentIndex) {
      await queryInterface.removeIndex('projects', projectAuthorIndex);
    }
  },
};
