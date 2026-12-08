const { isVisibleText } = require('./text.validation');
const { HttpError } = require('../errors/http-error');

const meetingStatuses = ['pending', 'approved', 'rejected', 'cancelled', 'completed'];
const openMeetingStatuses = ['pending', 'approved'];

function isMeetingDate(value) {
  return value instanceof Date && value.getUTCFullYear() >= 1000 && value.getUTCFullYear() <= 9999;
}

function isMeetingNote(value) {
  return isVisibleText(value) && Buffer.byteLength(value, 'utf8') <= 65535;
}

function invalidMeetingInput() {
  return new HttpError(400, 'VALIDATION_ERROR', 'Görüşme isteğindeki alanlar geçersiz.');
}

function readMeetingInput(input) {
  if (!input || typeof input !== 'object') throw invalidMeetingInput();
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) throw invalidMeetingInput();
  return input;
}

module.exports = { meetingStatuses, openMeetingStatuses, isMeetingDate, isMeetingNote, readMeetingInput, invalidMeetingInput };
