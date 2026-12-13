const { Router } = require('express');
const { createHealthHandler } = require('../controllers/health.controller');
const { createAuthRouter } = require('./auth.routes');
const { createDashboardRouter } = require('./dashboard.routes');
const { createMeetingRouter } = require('./meeting.routes');
const { createNotificationRouter } = require('./notification.routes');
const { createProjectRouter } = require('./project.routes');

function createApiRouter(database, auth, localHttp, projects, meetings, feedback, dashboard, notifications) {
  const router = Router();

  router.get('/health', createHealthHandler(database));
  if (auth) router.use('/auth', createAuthRouter(auth, localHttp));
  if (auth && dashboard) router.use(createDashboardRouter(dashboard, auth, localHttp));
  if (auth && projects) router.use(createProjectRouter(projects, auth, localHttp, feedback));
  if (auth && meetings) router.use(createMeetingRouter(meetings, auth, localHttp));
  if (auth && notifications) router.use('/notifications', createNotificationRouter(notifications, auth, localHttp));

  router.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API uç noktası bulunamadı.' },
    });
  });

  return router;
}

module.exports = { createApiRouter };
