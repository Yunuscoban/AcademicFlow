const { HttpError } = require('../errors/http-error');

function requireTrustedOrigin(origins) {
  return (request, _response, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !origins.has(request.get('Origin'))) {
      throw new HttpError(403, 'INVALID_ORIGIN', 'İstek kaynağına izin verilmiyor.');
    }
    next();
  };
}

module.exports = { requireTrustedOrigin };
