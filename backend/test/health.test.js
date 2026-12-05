const request = require('supertest');
const { createApp } = require('../src/app');

describe('GET /api/health', () => {
  let database;
  let app;

  beforeEach(() => {
    database = { authenticate: jest.fn().mockResolvedValue(undefined) };
    app = createApp({ database });
  });

  test('returns 200 and verifies the database connection', async () => {
    await request(app)
      .get('/api/health')
      .expect('Cache-Control', 'no-store')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect(200, { data: { status: 'ok', database: 'up' } });

    expect(database.authenticate).toHaveBeenCalledTimes(1);
  });

  test('returns a public 503 response when MySQL is unavailable', async () => {
    database.authenticate.mockRejectedValue(new Error('Internal connection details'));

    await request(app)
      .get('/api/health')
      .expect('Cache-Control', 'no-store')
      .expect(503, {
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Veritabanı bağlantısı şu anda kullanılamıyor.',
        },
      });
  });

  test('checks the connection again after a database failure', async () => {
    database.authenticate.mockRejectedValueOnce(new Error('Temporary outage'));

    await request(app).get('/api/health').expect(503);
    await request(app).get('/api/health').expect(200);

    expect(database.authenticate).toHaveBeenCalledTimes(2);
  });

  test('returns a JSON 404 for an unknown API route', async () => {
    await request(app)
      .get('/api/unknown')
      .set('Accept', 'text/html')
      .expect('Content-Type', /json/)
      .expect(404, {
        error: { code: 'NOT_FOUND', message: 'API uç noktası bulunamadı.' },
      });

    expect(database.authenticate).not.toHaveBeenCalled();
  });
});
