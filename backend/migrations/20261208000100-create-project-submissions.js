const table = 'project_submissions';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(table, {
      student_id: {
        type: Sequelize.INTEGER.UNSIGNED, allowNull: false, primaryKey: true,
        references: { model: 'users', key: 'id' }, onDelete: 'CASCADE', onUpdate: 'RESTRICT',
      },
      operation_key: { type: Sequelize.CHAR(32), allowNull: false, primaryKey: true },
      request_hash: { type: Sequelize.CHAR(64), allowNull: false },
      // Retain the original ID after project deletion so an old retry cannot create a new project.
      project_id: { type: Sequelize.INTEGER.UNSIGNED, allowNull: true },
    }, { engine: 'InnoDB' });
  },

  async down(queryInterface) {
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      await session.query('LOCK TABLES `project_submissions` WRITE');
      const [submissions] = await session.query('SELECT 1 FROM `project_submissions` LIMIT 1');
      if (submissions.length) throw new Error('Cannot remove recorded project submissions. Use a forward migration.');
      await session.query('DROP TABLE `project_submissions`');
    } finally {
      await manager.destroyConnection(connection);
    }
  },
};
