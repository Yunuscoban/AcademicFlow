const { getDatabaseConfig } = require('./database');

module.exports = { runtime: getDatabaseConfig() };
