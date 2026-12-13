const { Router, raw } = require('express');
const { HttpError } = require('../errors/http-error');
const { createAuthenticate, requireRole } = require('../middleware/auth.middleware');
const { requireTrustedOrigin } = require('../middleware/origin.middleware');
const { createSessions } = require('../services/session.service');
const { maxId, readPagination, readPositiveInteger, readQuery } = require('../validation/query.validation');

const parseBody = raw({ type: () => true, limit: '64kb', inflate: false });
const invalid = () => new HttpError(400, 'VALIDATION_ERROR', 'Bildirim isteği geçersiz.');

function noQuery(request, _response, next) {
  readQuery(request.originalUrl, [], invalid);
  next();
}

function noBody(request, _response, next) {
  if (request.body?.length) return next(new HttpError(400, 'UNEXPECTED_BODY', 'Bu istek gövde içeremez.'));
  return next();
}

function createNotificationRouter(service, { User, config }, localHttp) {
  const router = Router();
  const authenticate = createAuthenticate(User, createSessions(config.secret, localHttp));
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  }, authenticate, requireRole('student', 'advisor'));
  router.use((request, _response, next) => {
    const viewer = request.get('X-AcademicFlow-Viewer');
    if (viewer !== undefined && viewer !== `${request.user.role}:${request.user.id}`) {
      throw new HttpError(409, 'NOTIFICATION_SESSION_CHANGED', 'Bildirim oturumu değişti.');
    }
    next();
  });
  const write = [requireTrustedOrigin(config.origins), noQuery, parseBody, noBody];

  router.get('/', async (request, response) => {
    const query = readQuery(request.originalUrl, ['status', 'page', 'pageSize', 'includePreview'], invalid);
    const status = query.status ?? 'all';
    if (!['all', 'read', 'unread'].includes(status) || (query.includePreview !== undefined && query.includePreview !== '1')) throw invalid();
    return response.json(await service.list(request.user, {
      status, ...readPagination(query, invalid), ...(query.includePreview && { includePreview: true }),
    }));
  });
  router.get('/unread-count', noQuery, async (request, response) => {
    return response.json({ data: { count: await service.unreadCount(request.user.id) } });
  });
  router.patch('/read-all', write, async (request, response) => {
    return response.json({ data: { updated: await service.markAllRead(request.user.id) } });
  });
  router.patch('/:notificationId/read', write, async (request, response) => {
    const notificationId = readPositiveInteger(request.params.notificationId, maxId, invalid);
    await service.markRead(request.user.id, notificationId);
    return response.status(204).end();
  });
  return router;
}

module.exports = { createNotificationRouter };
