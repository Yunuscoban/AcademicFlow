const { HttpError } = require('../errors/http-error');

const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function invalidInput() {
  return new HttpError(400, 'VALIDATION_ERROR', 'Hesap bilgileri geçersiz.');
}

function readCredentials(body, fields, minPasswordLength) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== fields.length
    || !fields.every((field) => Object.hasOwn(body, field) && typeof body[field] === 'string')) {
    throw invalidInput();
  }

  const email = body.email.trim().toLowerCase();
  const { password } = body;
  if (email.length > 254 || email.indexOf('@') > 64 || !emailPattern.test(email)
    || !password.isWellFormed() || Buffer.byteLength(password, 'utf8') > 72
    || [...password].length < minPasswordLength) {
    throw invalidInput();
  }

  return { email, password };
}

function readRegistration(body) {
  const credentials = readCredentials(body, ['fullName', 'email', 'password'], 12);
  const fullName = body.fullName.trim();
  if (/[\r\n]/.test(credentials.password) || !fullName || !fullName.isWellFormed()
    || [...fullName].length > 120 || /\p{Cc}/u.test(fullName)) {
    throw invalidInput();
  }

  return { ...credentials, fullName };
}

function readLogin(body) {
  return readCredentials(body, ['email', 'password'], 1);
}

function validateAuthBody(readBody) {
  return (request, _response, next) => {
    request.authInput = readBody(request.body);
    next();
  };
}

module.exports = { readRegistration, readLogin, validateAuthBody };
