function createHealthHandler(database) {
  return async function getHealth(_request, response) {
    response.set('Cache-Control', 'no-store');

    try {
      await database.authenticate();
    } catch {
      return response.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Veritabanı bağlantısı şu anda kullanılamıyor.',
        },
      });
    }

    return response.json({ data: { status: 'ok', database: 'up' } });
  };
}

module.exports = { createHealthHandler };
