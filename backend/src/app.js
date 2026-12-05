const { extname, join } = require('node:path');
const express = require('express');
const helmet = require('helmet');
const { createApiRouter } = require('./routes/api.routes');

function createApp({ database, frontendDirectory, localHttp = false }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet({
    strictTransportSecurity: localHttp ? false : undefined,
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: localHttp ? null : [] },
    },
  }));
  app.use('/api', createApiRouter(database));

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

  app.use((error, _request, response, next) => {
    if (response.headersSent) {
      return next(error);
    }

    return response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Bir sunucu hatası oluştu.' },
    });
  });

  return app;
}

module.exports = { createApp };
