const { Router } = require('express');
const { HttpError } = require('../errors/http-error');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { createSessions } = require('../services/session.service');
const { readQuery } = require('../validation/query.validation');

function createDashboardRouter(readDashboard, { User, config }, localHttp) {
  const router = Router();
  const authenticate = createAuthenticate(User, createSessions(config.secret, localHttp));

  router.get('/dashboard', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  }, authenticate, requireRole('student', 'advisor'), async (request, response) => {
    readQuery(request.originalUrl, [], () => new HttpError(400, 'VALIDATION_ERROR', 'Sorgu parametreleri geçersiz.'));
    const { id, role } = request.user;
    const summary = await readDashboard(request.user);
    return response.json({ data: { ...summary, viewer: { id, role } } });
  });
  return router;
}

module.exports = { createDashboardRouter };
