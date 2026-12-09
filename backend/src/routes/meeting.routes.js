const { Router, json } = require('express');
const { createMeetingController } = require('../controllers/meeting.controller');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { requireTrustedOrigin } = require('../middleware/origin.middleware');
const { createSessions } = require('../services/session.service');
const { readMeetingWriteQuery } = require('../validation/meeting.validation');

function rejectQuery(request, _response, next) {
  readMeetingWriteQuery(request.originalUrl);
  next();
}

function createMeetingRouter(service, { User, config }, localHttp) {
  const router = Router();
  const controller = createMeetingController(service);
  const authenticate = createAuthenticate(User, createSessions(config.secret, localHttp));
  const protectedRoute = [(_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  }, authenticate];
  const participant = requireRole('student', 'advisor');
  const parseJson = json({ limit: '64kb', inflate: false });
  const writeRoute = [requireTrustedOrigin(config.origins), rejectQuery, parseJson];

  router.get('/meetings', protectedRoute, participant, controller.list);
  router.post('/projects/:projectId/meetings', protectedRoute, requireRole('student'), writeRoute, controller.create);
  router.patch('/meetings/:meetingId/status', protectedRoute, participant, writeRoute, controller.updateStatus);

  return router;
}

module.exports = { createMeetingRouter };
