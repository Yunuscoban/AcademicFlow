const { HttpError } = require('../errors/http-error');

const projectTypes = ['thesis', 'graduation_project'];
const projectStatuses = ['pending', 'active', 'rejected', 'completed'];
const textLimits = { title: 200, description: 5000, decisionNote: 2000 };
const maxId = 4294967295;
const maxRevision = 4294967295;
const editableFields = ['title', 'description', 'type', 'advisorId'];
const listFields = ['q', 'type', 'status', 'page', 'pageSize'];

function isProjectText(value, maxLength) {
  return typeof value === 'string' && value.isWellFormed()
    && /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{C}\p{M}\u2800]/u.test(value)
    && Array.from(value).length <= maxLength;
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

function positiveInteger(value, max = maxId) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) throw invalidRequest();
  const number = Number(value);
  if (number < 1 || number > max) throw invalidRequest();
  return number;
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
  if (typeof value !== 'string' || !/^[0-9a-f]{32}$/.test(value)) throw invalidRequest();
  return value;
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
  const queryStart = url.indexOf('?');
  const raw = queryStart === -1 ? '' : url.slice(queryStart);
  // URLSearchParams repairs malformed sequences, so check their encoding first.
  try {
    decodeURIComponent(raw);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    throw invalidRequest();
  }
  const query = Object.create(null);
  for (const [field, value] of new URLSearchParams(raw)) {
    if (!fields.includes(field) || Object.hasOwn(query, field)) throw invalidRequest();
    query[field] = value;
  }
  return query;
}

function readList(url) {
  const { q = '', type, status, page = '1', pageSize = '10' } = readQuery(url, listFields);
  if (!q.isWellFormed() || /\p{Cc}/u.test(q) || Array.from(q).length > textLimits.title
    || (type !== undefined && !projectTypes.includes(type))
    || (status !== undefined && !projectStatuses.includes(status))) throw invalidRequest();
  return { q: q.trim(), type, status, page: positiveInteger(page), pageSize: positiveInteger(pageSize, 50) };
}

module.exports = {
  projectTypes, projectStatuses, textLimits, maxId, maxRevision, isProjectText,
  readProjectId: positiveInteger, readCreation, readSubmissionKey, readEdit, readTracking, readQuery, readList,
};
