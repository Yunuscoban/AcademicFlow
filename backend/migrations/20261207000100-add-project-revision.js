module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('projects', 'revision', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    });
  },

  async down(queryInterface) {
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      // MySQL DDL commits transactions. A session-level lock covers both the check and the ALTER.
      await session.query('LOCK TABLES `projects` WRITE');
      const [projects] = await session.query('SELECT 1 FROM `projects` LIMIT 1');
      if (projects.length !== 0) {
        throw new Error('Cannot remove project revisions while projects exist. Use a forward migration.');
      }
      await session.query('ALTER TABLE `projects` DROP COLUMN `revision`');
    } finally {
      // Closing the session releases its table locks on success and failure.
      await manager.destroyConnection(connection);
    }
  },
};
