const { HttpError } = require('../errors/http-error');
const { readIdempotencyKey } = require('./idempotency-key.validation');
const { isVisibleText } = require('./text.validation');
const { maxId, readQuery: readAllowedQuery, readPositiveInteger, readPagination } = require('./query.validation');

const projectTypes = ['thesis', 'graduation_project'];
const projectStatuses = ['pending', 'active', 'rejected', 'completed'];
const textLimits = { title: 200, description: 5000, decisionNote: 2000 };
const maxRevision = 4294967295;
const editableFields = ['title', 'description', 'type', 'advisorId'];
const listFields = ['q', 'type', 'status', 'page', 'pageSize'];

function isProjectText(value, maxLength) {
  return isVisibleText(value) && Array.from(value).length <= maxLength;
}

function invalidRequest() {
  return new HttpError(400, 'VALIDATION_ERROR', 'Proje isteğindeki alanlar geçersiz.');
}

function allowFields(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some((field) => !fields.includes(field))) {
    throw invalidRequest();
  }
}

function readProjectId(value) {
  return readPositiveInteger(value, maxId, invalidRequest);
}

function readAdvisorId(value) {
  if (!Number.isInteger(value) || value < 1 || value > maxId) throw invalidRequest();
  return value;
}

function validateProjectFields(input) {
  for (const field of ['title', 'description']) {
    if (Object.hasOwn(input, field) && !isProjectText(input[field], textLimits[field])) throw invalidRequest();
  }
  if (Object.hasOwn(input, 'type') && !projectTypes.includes(input.type)) throw invalidRequest();
  if (Object.hasOwn(input, 'advisorId')) readAdvisorId(input.advisorId);
  return input;
}

function readCreation(input) {
  allowFields(input, editableFields);
  if (!editableFields.every((field) => Object.hasOwn(input, field))) throw invalidRequest();
  return validateProjectFields(input);
}

function readSubmissionKey(value) {
  if (value === undefined) return;
  return readIdempotencyKey(value, invalidRequest);
}

function readEdit(input) {
  if (input?.action === 'resubmit') {
    allowFields(input, ['action', 'advisorId']);
    return { action: 'resubmit', advisorId: readAdvisorId(input.advisorId) };
  }
  allowFields(input, editableFields);
  if (Object.keys(input).length === 0) throw invalidRequest();
  return validateProjectFields(input);
}

function readTracking(input) {
  allowFields(input, ['action', 'progress', 'decisionNote', 'expectedRevision']);
  switch (input.action) {
    case 'approve':
    case 'reject':
      allowFields(input, ['action', 'decisionNote', 'expectedRevision']);
      if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1
        || input.expectedRevision > maxRevision) throw invalidRequest();
      if ((input.action === 'reject' || Object.hasOwn(input, 'decisionNote'))
        && !isProjectText(input.decisionNote, textLimits.decisionNote)) throw invalidRequest();
      return { action: input.action, decisionNote: input.decisionNote ?? null, expectedRevision: input.expectedRevision };
    case 'update_progress':
      allowFields(input, ['action', 'progress']);
      if (!Number.isInteger(input.progress) || input.progress < 0 || input.progress > 99) throw invalidRequest();
      return { action: input.action, progress: input.progress };
    case 'complete':
      allowFields(input, ['action']);
      return { action: input.action };
    default:
      throw invalidRequest();
  }
}

function readQuery(url, fields = []) {
  return readAllowedQuery(url, fields, invalidRequest);
}

function readList(url) {
  const query = readQuery(url, listFields);
  const { q = '', type, status } = query;
  if (!q.isWellFormed() || /\p{Cc}/u.test(q) || Array.from(q).length > textLimits.title
    || (type !== undefined && !projectTypes.includes(type))
    || (status !== undefined && !projectStatuses.includes(status))) throw invalidRequest();
  return { q: q.trim(), type, status, ...readPagination(query, invalidRequest) };
}

module.exports = {
  projectTypes, projectStatuses, textLimits, maxId, maxRevision, isProjectText,
  readProjectId, readCreation, readSubmissionKey, readEdit, readTracking, readQuery, readList,
};
