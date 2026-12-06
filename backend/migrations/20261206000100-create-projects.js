module.exports = {
  async up(queryInterface) {
    // InnoDB applies this DDL statement atomically, including its indexes and constraints.
    await queryInterface.sequelize.query(`
      CREATE TABLE projects (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        student_id INT UNSIGNED NOT NULL,
        advisor_id INT UNSIGNED NOT NULL,
        title VARCHAR(200) NOT NULL,
        description TEXT NOT NULL,
        type ENUM('thesis', 'graduation_project') NOT NULL,
        status ENUM('pending', 'active', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
        progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
        decision_note VARCHAR(2000) NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (id),
        INDEX projects_student_status_idx (student_id, status),
        INDEX projects_advisor_status_idx (advisor_id, status),
        CONSTRAINT projects_student_fk FOREIGN KEY (student_id) REFERENCES users (id)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT projects_advisor_fk FOREIGN KEY (advisor_id) REFERENCES users (id)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT projects_distinct_participants_chk CHECK (student_id <> advisor_id),
        CONSTRAINT projects_title_chk CHECK (CHAR_LENGTH(TRIM(title)) > 0),
        CONSTRAINT projects_description_chk CHECK (
          CHAR_LENGTH(TRIM(description)) > 0 AND CHAR_LENGTH(description) <= 5000
        ),
        CONSTRAINT projects_type_chk CHECK (type <> ''),
        CONSTRAINT projects_status_chk CHECK (status <> ''),
        CONSTRAINT projects_progress_chk CHECK (progress BETWEEN 0 AND 100),
        CONSTRAINT projects_decision_note_chk CHECK (CHAR_LENGTH(TRIM(decision_note)) > 0)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('projects');
  },
};
