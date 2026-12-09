const maxId = 4294967295;

function readQuery(url, fields, invalid) {
  const queryStart = url.indexOf('?');
  const raw = queryStart === -1 ? '' : url.slice(queryStart);
  // URLSearchParams repairs malformed sequences, so check their encoding first.
  try {
    decodeURIComponent(raw);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    throw invalid();
  }
  const query = Object.create(null);
  for (const [field, value] of new URLSearchParams(raw)) {
    if (!fields.includes(field) || Object.hasOwn(query, field)) throw invalid();
    query[field] = value;
  }
  return query;
}

function readPositiveInteger(value, max, invalid) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) throw invalid();
  const number = Number(value);
  if (number < 1 || number > max) throw invalid();
  return number;
}

function readPagination({ page = '1', pageSize = '10' }, invalid) {
  return { page: readPositiveInteger(page, maxId, invalid), pageSize: readPositiveInteger(pageSize, 50, invalid) };
}

module.exports = { maxId, readQuery, readPositiveInteger, readPagination };
