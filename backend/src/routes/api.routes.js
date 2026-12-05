const { Router } = require('express');
const { createHealthHandler } = require('../controllers/health.controller');
const { createAuthRouter } = require('./auth.routes');

function createApiRouter(database, auth, localHttp) {
  const router = Router();

  router.get('/health', createHealthHandler(database));
  if (auth) router.use('/auth', createAuthRouter(auth, localHttp));

  router.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API uç noktası bulunamadı.' },
    });
  });

  return router;
}

module.exports = { createApiRouter };
