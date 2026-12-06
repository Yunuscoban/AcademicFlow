const { DataTypes } = require('sequelize');

function defineUser(database) {
  return database.define('User', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    fullName: { type: DataTypes.STRING(120), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: false, unique: 'users_email_unique' },
    passwordHash: { type: DataTypes.STRING(255), allowNull: false },
    role: { type: DataTypes.ENUM('student', 'advisor'), allowNull: false },
  }, {
    tableName: 'users',
    underscored: true,
    defaultScope: { attributes: { exclude: ['passwordHash'] } },
    scopes: {
      withPassword: { attributes: ['id', 'fullName', 'email', 'passwordHash', 'role'] },
      projectParticipant: { attributes: ['id', 'fullName', 'role'] },
    },
  });
}

module.exports = { defineUser };
