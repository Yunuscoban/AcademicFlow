const { HttpError } = require('../errors/http-error');
const { readIdempotencyKey } = require('./idempotency-key.validation');
const { readPagination, readQuery } = require('./query.validation');
const { isVisibleText } = require('./text.validation');

function invalidFeedbackInput() {
  return new HttpError(400, 'VALIDATION_ERROR', 'Geri bildirim isteğindeki alanlar geçersiz.');
}

function isFeedbackBody(value) {
  return isVisibleText(value) && Buffer.byteLength(value, 'utf8') <= 65535;
}

function readFeedbackInput(input) {
  const prototype = input && typeof input === 'object' ? Object.getPrototypeOf(input) : undefined;
  if ((prototype !== Object.prototype && prototype !== null) || !Object.hasOwn(input, 'body') ||
    Object.keys(input).length !== 1 || !isFeedbackBody(input.body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Geçerli bir geri bildirim metni girilmelidir.');
  }
  return input.body;
}

const readFeedbackKey = (value) => readIdempotencyKey(value, invalidFeedbackInput);
const readFeedbackList = (url) => readPagination(readQuery(url, ['page', 'pageSize'], invalidFeedbackInput), invalidFeedbackInput);

module.exports = { isFeedbackBody, readFeedbackInput, readFeedbackKey, readFeedbackList };
