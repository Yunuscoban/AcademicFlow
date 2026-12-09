const idempotencyKeyPattern = /^[0-9a-f]{32}$/;

function readIdempotencyKey(value, invalid) {
  if (typeof value !== 'string' || !idempotencyKeyPattern.test(value)) throw invalid();
  return value;
}

module.exports = { idempotencyKeyPattern, readIdempotencyKey };
