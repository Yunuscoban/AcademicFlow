const { HttpError } = require('../errors/http-error');

const bodyErrors = {
  'entity.parse.failed': new HttpError(400, 'INVALID_JSON', 'JSON gövdesi geçersiz.'),
  'entity.too.large': new HttpError(413, 'BODY_TOO_LARGE', 'İstek gövdesi çok büyük.'),
  'encoding.unsupported': new HttpError(415, 'UNSUPPORTED_BODY', 'İstek kodlaması desteklenmiyor.'),
  'charset.unsupported': new HttpError(415, 'UNSUPPORTED_BODY', 'İstek karakter kümesi desteklenmiyor.'),
  'request.aborted': new HttpError(400, 'INVALID_BODY', 'İstek gövdesi tamamlanamadı.'),
  'request.size.invalid': new HttpError(400, 'INVALID_BODY', 'İstek gövdesinin boyutu geçersiz.'),
};

function publicErrorFor(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof URIError && error.status === 400) {
    return new HttpError(400, 'INVALID_PATH', 'İstek yolu geçersiz.');
  }
  if (Object.hasOwn(bodyErrors, error.type)) return bodyErrors[error.type];
  return new HttpError(500, 'INTERNAL_ERROR', 'Bir sunucu hatası oluştu.');
}

function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  const publicError = publicErrorFor(error);
  return response.status(publicError.status).json({
    error: { code: publicError.code, message: publicError.message },
  });
}

module.exports = { errorHandler };
