const { isVisibleText } = require('./text.validation');
const { HttpError } = require('../errors/http-error');
const { readIdempotencyKey } = require('./idempotency-key.validation');
const { maxId, readQuery, readPositiveInteger, readPagination } = require('./query.validation');

const meetingStatuses = ['pending', 'approved', 'rejected', 'cancelled', 'completed'];
const openMeetingStatuses = ['pending', 'approved'];
const listFields = ['projectId', 'status', 'page', 'pageSize'];
const requestFields = ['startsAt', 'endsAt', 'requestNote'];
const statusFields = { approve: ['action'], reject: ['action', 'decisionNote'], cancel: ['action', 'decisionNote'], complete: ['action', 'outcome'] };
const dateTimeWithOffset = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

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

function allowFields(input, fields) {
  if (Object.keys(input).some((field) => !fields.includes(field))) throw invalidMeetingInput();
}

function readMeetingDate(value) {
  const match = typeof value === 'string' && dateTimeWithOffset.exec(value);
  if (!match || match[0] !== value) throw invalidMeetingInput();
  const [, minute, second = '00', fraction = '', offset] = match;
  const local = `${minute}:${second}.${fraction.padEnd(3, '0')}`;
  // Verify the calendar before applying the offset because Date can normalize dates such as February 30.
  const calendar = new Date(`${local}Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString() !== `${local}Z` || offset === '-00:00') {
    throw invalidMeetingInput();
  }
  const date = new Date(`${local}${offset}`);
  if (!isMeetingDate(date)) throw invalidMeetingInput();
  return date;
}

function readMeetingRequest(body) {
  const input = readMeetingInput(body);
  allowFields(input, requestFields);
  return { startsAt: readMeetingDate(input.startsAt), endsAt: readMeetingDate(input.endsAt), requestNote: input.requestNote ?? null };
}

function readMeetingStatus(body) {
  const input = readMeetingInput(body);
  if (typeof input.action !== 'string' || !Object.hasOwn(statusFields, input.action)) throw invalidMeetingInput();
  allowFields(input, statusFields[input.action]);
  return input;
}

const readMeetingId = (value) => readPositiveInteger(value, maxId, invalidMeetingInput);
const readMeetingKey = (value) => readIdempotencyKey(value, invalidMeetingInput);

function readMeetingWriteQuery(url) {
  readQuery(url, [], invalidMeetingInput);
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

module.exports = {
  meetingStatuses, openMeetingStatuses, isMeetingDate, isMeetingNote, readMeetingInput, invalidMeetingInput,
  readMeetingList, readMeetingRequest, readMeetingStatus, readMeetingId, readMeetingKey, readMeetingWriteQuery,
};
