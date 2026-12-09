const { Router } = require('express');
const { createMeetingListHandler } = require('../controllers/meeting.controller');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { createSessions } = require('../services/session.service');

function createMeetingRouter(service, { User, config }, localHttp) {
  const router = Router();
  const authenticate = createAuthenticate(User, createSessions(config.secret, localHttp));

  router.get('/meetings', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  }, authenticate, requireRole('student', 'advisor'), createMeetingListHandler(service));

  return router;
}

module.exports = { createMeetingRouter };
