const { extname, join } = require('node:path');
const express = require('express');
const helmet = require('helmet');
const { errorHandler } = require('./middleware/error-handler');
const { createApiRouter } = require('./routes/api.routes');

function createApp({ database, frontendDirectory, localHttp = false, auth, projects, meetings, feedback, dashboard, notifications }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(helmet({
    strictTransportSecurity: localHttp ? false : undefined,
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: localHttp ? null : [] },
    },
  }));
  app.use('/api', createApiRouter(database, auth, localHttp, projects, meetings, feedback, dashboard, notifications));

  if (frontendDirectory) {
    app.use(express.static(frontendDirectory));
    app.get('/{*path}', (request, response, next) => {
      if (extname(request.path) || !request.accepts('html')) {
        return next();
      }

      return response.sendFile(join(frontendDirectory, 'index.html'));
    });
  }

  app.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Sayfa bulunamadı.' },
    });
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
