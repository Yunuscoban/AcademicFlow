const { randomBytes } = require('node:crypto');
const bcrypt = require('bcrypt');
const { UniqueConstraintError } = require('sequelize');
const { HttpError } = require('../errors/http-error');

const bcryptRounds = 12;
let dummyPasswordHash;

function userIdentity({ id, fullName, email, role }) {
  return { id, fullName, email, role };
}

function createAuthService(User) {
  async function createAccount({ fullName, email, password }, role) {
    const passwordHash = await bcrypt.hash(password, bcryptRounds);
    try {
      const user = await User.create({ fullName, email, passwordHash, role });
      return userIdentity(user);
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw new HttpError(409, 'EMAIL_EXISTS', 'Bu e-posta adresi zaten kayıtlı.');
      }
      throw error;
    }
  }

  async function login({ email, password }) {
    const user = await User.scope('withPassword').findOne({ where: { email } });

    // Keep the password check comparable when the account does not exist.
    const passwordHash = user?.passwordHash
      ?? await (dummyPasswordHash ??= bcrypt.hash(randomBytes(32), bcryptRounds));
    const matches = await bcrypt.compare(password, passwordHash);
    if (!user || !matches) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'E-posta adresi veya parola hatalı.');
    }
    return userIdentity(user);
  }

  return {
    registerStudent: (input) => createAccount(input, 'student'),
    createAdvisor: (input) => createAccount(input, 'advisor'),
    login,
  };
}

module.exports = { createAuthService, userIdentity };
