module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE meetings (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        project_id INT UNSIGNED NOT NULL,
        starts_at DATETIME(3) NOT NULL,
        ends_at DATETIME(3) NOT NULL,
        status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'pending',
        request_note TEXT NULL,
        decision_note TEXT NULL,
        outcome TEXT NULL,
        created_at DATETIME(3) NOT NULL,
        updated_at DATETIME(3) NOT NULL,
        PRIMARY KEY (id),
        INDEX meetings_project_status_starts_idx (project_id, status, starts_at),
        CONSTRAINT meetings_project_fk FOREIGN KEY (project_id) REFERENCES projects (id)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT meetings_interval_chk CHECK (starts_at < ends_at),
        CONSTRAINT meetings_status_chk CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
        CONSTRAINT meetings_rejection_note_chk CHECK (
          status <> 'rejected' OR (decision_note IS NOT NULL AND CHAR_LENGTH(TRIM(decision_note)) > 0)
        ),
        CONSTRAINT meetings_completion_outcome_chk CHECK (
          status <> 'completed' OR (outcome IS NOT NULL AND CHAR_LENGTH(TRIM(outcome)) > 0)
        )
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci
    `);
  },

  async down(queryInterface) {
    const manager = queryInterface.sequelize.connectionManager;
    const connection = await manager.getConnection({ useMaster: true });
    try {
      const session = connection.promise();
      // Hold the lock from the empty-table check through DDL on the same session.
      await session.query('LOCK TABLES `meetings` WRITE');
      const [meetings] = await session.query('SELECT 1 FROM `meetings` LIMIT 1');
      if (meetings.length) throw new Error('Cannot remove recorded meetings. Use a forward migration.');
      await session.query('DROP TABLE `meetings`');
    } finally {
      await manager.destroyConnection(connection);
    }
  },
};
