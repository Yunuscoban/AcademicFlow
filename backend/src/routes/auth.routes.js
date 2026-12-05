const { Router, json } = require('express');
const { createAuthController } = require('../controllers/auth.controller');
const { createAuthRateLimits } = require('../middleware/auth-rate-limit');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { requireTrustedOrigin } = require('../middleware/origin.middleware');
const { createAuthService } = require('../services/auth.service');
const { createSessions } = require('../services/session.service');
const { readRegistration, readLogin, validateAuthBody } = require('../validation/auth.validation');

function createAuthRouter({ User, config }, localHttp) {
  const router = Router();
  const sessions = createSessions(config.secret, localHttp);
  const controller = createAuthController(createAuthService(User), sessions);
  const authenticate = createAuthenticate(User, sessions);
  const limits = createAuthRateLimits();
  const parseJson = json({ limit: '8kb', inflate: false });

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireTrustedOrigin(config.origins));
  router.post('/register', limits.registerByIp, parseJson, validateAuthBody(readRegistration), controller.register);
  router.post('/login', limits.loginByIp, parseJson, validateAuthBody(readLogin), limits.loginByEmailAndIp, controller.login);
  router.get('/me', authenticate, requireRole('student', 'advisor'), controller.me);
  router.post('/logout', controller.logout);

  return router;
}

module.exports = { createAuthRouter };
