const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { Sequelize } = require('sequelize');

function getDatabaseConfig() {
  const envFile = resolve(__dirname, '../../../.env');
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }

  for (const name of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) {
    if (!process.env[name]?.trim()) {
      throw new Error(`${name} is required.`);
    }
  }

  const port = Number(process.env.DB_PORT ?? 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be an integer between 1 and 65535.');
  }

  return {
    dialect: 'mysql',
    host: process.env.DB_HOST,
    port,
    database: process.env.DB_NAME,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    logging: false,
    timezone: '+00:00',
    dialectOptions: { connectTimeout: 3000 },
    pool: { acquire: 5000 },
  };
}

function createDatabase() {
  return new Sequelize(getDatabaseConfig());
}

module.exports = { createDatabase, getDatabaseConfig };
