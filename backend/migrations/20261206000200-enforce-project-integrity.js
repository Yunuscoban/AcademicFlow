const userRoleIndex = 'users_id_role_unique';
const userRoleType = "ENUM('student', 'advisor') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci";
const projectCodeType = 'VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin';
// ICU whitespace plus U+FEFF, matching the project model's blank-text rule.
const nonWhitespace = "CONCAT('[^[:space:]', CONVERT(0xEFBBBF USING utf8mb4), ']') COLLATE utf8mb4_0900_as_ci";

async function hasRoleIndex(queryInterface) {
  const indexes = await queryInterface.showIndex('users');
  return indexes.some(({ name }) => name === userRoleIndex);
}

module.exports = {
  async up(queryInterface) {
    // The index and the project ALTER commit independently. On retry, either step may already exist.
    if (!(await hasRoleIndex(queryInterface))) {
      await queryInterface.addIndex('users', ['id', 'role'], { name: userRoleIndex, unique: true });
    }
    const columns = await queryInterface.describeTable('projects');
    if (columns.student_role) return;

    await queryInterface.sequelize.query(`
      ALTER TABLE projects
        DROP CHECK projects_type_chk,
        DROP CHECK projects_status_chk,
        DROP CHECK projects_title_chk,
        DROP CHECK projects_description_chk,
        DROP CHECK projects_decision_note_chk,
        MODIFY COLUMN type ${projectCodeType} NOT NULL,
        MODIFY COLUMN status ${projectCodeType} NOT NULL DEFAULT 'pending',
        ADD COLUMN student_role ${userRoleType} GENERATED ALWAYS AS ('student') STORED NOT NULL,
        ADD COLUMN advisor_role ${userRoleType} GENERATED ALWAYS AS ('advisor') STORED NOT NULL,
        ADD INDEX projects_student_role_idx (student_id, student_role),
        ADD INDEX projects_advisor_role_idx (advisor_id, advisor_role),
        ADD CONSTRAINT projects_student_role_fk FOREIGN KEY (student_id, student_role) REFERENCES users (id, role)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        ADD CONSTRAINT projects_advisor_role_fk FOREIGN KEY (advisor_id, advisor_role) REFERENCES users (id, role)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        ADD CONSTRAINT projects_type_chk CHECK (type IN ('thesis', 'graduation_project')),
        ADD CONSTRAINT projects_status_chk CHECK (status IN ('pending', 'active', 'rejected', 'completed')),
        ADD CONSTRAINT projects_title_chk CHECK (REGEXP_LIKE(title, ${nonWhitespace})),
        ADD CONSTRAINT projects_description_chk CHECK (
          CHAR_LENGTH(description) <= 5000 AND REGEXP_LIKE(description, ${nonWhitespace})
        ),
        ADD CONSTRAINT projects_decision_note_chk CHECK (REGEXP_LIKE(decision_note, ${nonWhitespace}))
    `);
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('projects');
    if (columns.student_role) {
      await queryInterface.sequelize.query(`
        ALTER TABLE projects
          DROP FOREIGN KEY projects_student_role_fk,
          DROP FOREIGN KEY projects_advisor_role_fk,
          DROP INDEX projects_student_role_idx,
          DROP INDEX projects_advisor_role_idx,
          DROP COLUMN student_role,
          DROP COLUMN advisor_role,
          DROP CHECK projects_type_chk,
          DROP CHECK projects_status_chk,
          DROP CHECK projects_title_chk,
          DROP CHECK projects_description_chk,
          DROP CHECK projects_decision_note_chk,
          MODIFY COLUMN type ENUM('thesis', 'graduation_project') NOT NULL,
          MODIFY COLUMN status ENUM('pending', 'active', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
          ADD CONSTRAINT projects_type_chk CHECK (type <> ''),
          ADD CONSTRAINT projects_status_chk CHECK (status <> ''),
          ADD CONSTRAINT projects_title_chk CHECK (CHAR_LENGTH(TRIM(title)) > 0),
          ADD CONSTRAINT projects_description_chk CHECK (
            CHAR_LENGTH(TRIM(description)) > 0 AND CHAR_LENGTH(description) <= 5000
          ),
          ADD CONSTRAINT projects_decision_note_chk CHECK (CHAR_LENGTH(TRIM(decision_note)) > 0)
      `);
    }
    if (await hasRoleIndex(queryInterface)) {
      await queryInterface.removeIndex('users', userRoleIndex);
    }
  },
};
