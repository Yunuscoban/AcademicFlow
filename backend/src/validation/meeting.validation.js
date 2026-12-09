const { isVisibleText } = require('./text.validation');
const { HttpError } = require('../errors/http-error');
const { maxId, readQuery, readPositiveInteger, readPagination } = require('./query.validation');

const meetingStatuses = ['pending', 'approved', 'rejected', 'cancelled', 'completed'];
const openMeetingStatuses = ['pending', 'approved'];
const listFields = ['projectId', 'status', 'page', 'pageSize'];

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

function readMeetingList(url) {
  const query = readQuery(url, listFields, invalidMeetingInput);
  const { projectId, status } = query;
  if (status !== undefined && !meetingStatuses.includes(status)) throw invalidMeetingInput();
  return {
    projectId: projectId === undefined ? undefined : readPositiveInteger(projectId, maxId, invalidMeetingInput),
    status,
    ...readPagination(query, invalidMeetingInput),
  };
}

module.exports = { meetingStatuses, openMeetingStatuses, isMeetingDate, isMeetingNote, readMeetingInput, invalidMeetingInput, readMeetingList };
