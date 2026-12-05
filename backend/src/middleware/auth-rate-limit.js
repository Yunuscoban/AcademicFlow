const { createHash } = require('node:crypto');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { HttpError } = require('../errors/http-error');

function createAuthRateLimits() {
  const minute = 60 * 1000;
  const options = {
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, _response, next) => next(
      new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.'),
    ),
  };

  return {
    registerByIp: rateLimit({ ...options, windowMs: 60 * minute, limit: 10 }),
    loginByIp: rateLimit({
      ...options, windowMs: 15 * minute, limit: 30, skipSuccessfulRequests: true,
    }),
    loginByEmailAndIp: rateLimit({
      ...options,
      windowMs: 15 * minute,
      limit: 5,
      skipSuccessfulRequests: true,
      keyGenerator: (request) => {
        const emailKey = createHash('sha256').update(request.authInput.email).digest('hex');
        return `${ipKeyGenerator(request.ip)}:${emailKey}`;
      },
    }),
  };
}

module.exports = { createAuthRateLimits };
