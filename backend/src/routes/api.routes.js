const { Router } = require('express');
const { createHealthHandler } = require('../controllers/health.controller');

function createApiRouter(database) {
  const router = Router();

  router.get('/health', createHealthHandler(database));

  router.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API uç noktası bulunamadı.' },
    });
  });

  return router;
}

module.exports = { createApiRouter };
