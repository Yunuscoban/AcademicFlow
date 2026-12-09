module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE meetings
        ADD COLUMN request_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
        ADD UNIQUE INDEX meetings_project_request_key_unique (project_id, request_key)
    `);
  },

  async down(queryInterface) {
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      await session.query('LOCK TABLES `meetings` WRITE');
      const [requests] = await session.query('SELECT 1 FROM `meetings` WHERE `request_key` IS NOT NULL LIMIT 1');
      if (requests.length) throw new Error('Cannot remove recorded meeting request keys. Use a forward migration.');
      await session.query('ALTER TABLE `meetings` DROP INDEX `meetings_project_request_key_unique`, DROP COLUMN `request_key`');
    } finally {
      await manager.destroyConnection(connection);
    }
  },
};
