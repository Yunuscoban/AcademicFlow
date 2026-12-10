async function hasRequestKey(queryInterface) {
  const [columns] = await queryInterface.sequelize.query(`
    SELECT COLUMN_TYPE AS columnType, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS defaultValue,
      CHARACTER_SET_NAME AS charset, COLLATION_NAME AS collation, EXTRA AS extra
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'feedback' AND COLUMN_NAME = 'request_key'
  `);
  const [index] = await queryInterface.sequelize.query(`
    SELECT COLUMN_NAME AS columnName, NON_UNIQUE AS nonUnique, SUB_PART AS prefixLength,
      INDEX_TYPE AS indexType, IS_VISIBLE AS visible, COLLATION AS sortDirection
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'feedback' AND INDEX_NAME = 'feedback_project_request_key_unique'
    ORDER BY SEQ_IN_INDEX
  `);
  if (!columns.length && !index.length) return false;

  const [column] = columns;
  if (columns.length !== 1 || column.columnType !== 'char(32)' || column.nullable !== 'YES' ||
    column.defaultValue !== null || column.charset !== 'ascii' || column.collation !== 'ascii_bin' || column.extra !== '' ||
    index.length !== 2 || !index.every((field, position) =>
      field.columnName === ['project_id', 'request_key'][position] && Number(field.nonUnique) === 0 &&
      field.prefixLength === null && field.indexType === 'BTREE' && field.visible === 'YES' && field.sortDirection === 'A')) {
    throw new Error('Incompatible feedback request key schema. Review the schema before continuing.');
  }
  return true;
}

module.exports = {
  async up(queryInterface) {
    // Adopt committed DDL if the CLI was interrupted before recording it.
    if (await hasRequestKey(queryInterface)) return;
    await queryInterface.sequelize.query(`
      ALTER TABLE feedback
        ADD COLUMN request_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
        ADD UNIQUE INDEX feedback_project_request_key_unique (project_id, request_key)
    `);
  },

  async down(queryInterface) {
    if (!(await hasRequestKey(queryInterface))) return;
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      await session.query('LOCK TABLES `feedback` WRITE');
      const [requests] = await session.query('SELECT 1 FROM `feedback` WHERE `request_key` IS NOT NULL LIMIT 1');
      if (requests.length) throw new Error('Cannot remove recorded feedback request keys. Use a forward migration.');
      await session.query('ALTER TABLE `feedback` DROP INDEX `feedback_project_request_key_unique`, DROP COLUMN `request_key`');
    } finally {
      await manager.destroyConnection(connection);
    }
  },
};
