const { Router, json, raw } = require('express');
const { createProjectController } = require('../controllers/project.controller');
const { HttpError } = require('../errors/http-error');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { requireTrustedOrigin } = require('../middleware/origin.middleware');
const { createSessions } = require('../services/session.service');
const { readQuery } = require('../validation/project.validation');

const bodyLimit = '64kb';
const parseDeleteBody = raw({ type: () => true, limit: bodyLimit, inflate: false });

function rejectDeleteBody(request, response, next) {
  parseDeleteBody(request, response, (error) => {
    if (!error && request.body?.length > 0) {
      return next(new HttpError(400, 'UNEXPECTED_BODY', 'Silme isteği gövde içeremez.'));
    }
    return next(error);
  });
}

function rejectQuery(request, _response, next) {
  readQuery(request.originalUrl);
  next();
}

function createProjectRouter(service, { User, config }, localHttp) {
  const router = Router();
  const controller = createProjectController(service);
  const authenticate = createAuthenticate(User, createSessions(config.secret, localHttp));
  const protectedRoute = [
    (_request, response, next) => {
      response.set('Cache-Control', 'no-store');
      next();
    },
    authenticate,
    requireTrustedOrigin(config.origins),
  ];
  const student = requireRole('student');
  const advisor = requireRole('advisor');
  const participant = requireRole('student', 'advisor');
  const parseJson = json({ limit: bodyLimit, inflate: false });

  router.get('/advisors', protectedRoute, student, rejectQuery, controller.listAdvisors);
  router.get('/students', protectedRoute, advisor, rejectQuery, controller.listStudents);
  router.get('/projects', protectedRoute, participant, controller.list);
  router.post('/projects', protectedRoute, student, rejectQuery, parseJson, controller.create);
  router.get('/projects/:projectId', protectedRoute, participant, rejectQuery, controller.find);
  router.patch('/projects/:projectId', protectedRoute, student, rejectQuery, parseJson, controller.edit);
  router.delete('/projects/:projectId', protectedRoute, student, rejectQuery, rejectDeleteBody, controller.remove);
  router.patch('/projects/:projectId/tracking', protectedRoute, advisor, rejectQuery, parseJson, controller.updateTracking);

  return router;
}

module.exports = { createProjectRouter };
