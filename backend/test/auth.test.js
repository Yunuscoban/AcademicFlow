const { randomBytes } = require('node:crypto');
const bcrypt = require('bcrypt');
const express = require('express');
const jwt = require('jsonwebtoken');
const { UniqueConstraintError } = require('sequelize');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createAuthenticate, requireRole } = require('../src/middleware/auth.middleware');
const { errorHandler } = require('../src/middleware/error-handler');
const { createSessions } = require('../src/services/session.service');

const origin = 'http://127.0.0.1:8080';
const secret = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const email = 'ogrenci@example.test';
const registration = { fullName: 'Örnek Öğrenci', email, password };
const sessionName = 'academicflow_session';

function signedToken({ payload = {}, ...options } = {}) {
  return jwt.sign(payload, secret, {
    algorithm: 'HS256', issuer: 'academicflow', audience: 'academicflow-web',
    subject: '1', expiresIn: 1800, ...options,
  });
}

describe('authentication API', () => {
  let app;
  let User;
  let records;
  let passwordHash;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(password, 12);
  });

  beforeEach(() => {
    records = [];
    User = {
      create: jest.fn(async (fields) => {
        if (records.some((user) => user.email === fields.email)) throw new UniqueConstraintError({});
        const user = { id: records.length + 1, ...fields };
        records.push(user);
        return user;
      }),
      scope: jest.fn(() => ({
        findOne: async ({ where }) => records.find((user) => user.email === where.email),
      })),
      findByPk: jest.fn(async (id) => records.find((user) => user.id === id)),
    };
    app = makeApp(true);
  });

  function makeApp(localHttp) {
    return createApp({
      database: { authenticate: jest.fn() },
      localHttp,
      auth: { User, config: { secret, origins: new Set([localHttp ? origin : 'https://example.test']) } },
    });
  }

  function putAccount(role = 'student') {
    records.push({ id: 1, fullName: 'Örnek Kullanıcı', email, role, passwordHash });
  }

  test('registers only a student with normalized email and a bcrypt hash', async () => {
    const result = await request(app).post('/api/auth/register').set('Origin', origin)
      .send({ ...registration, fullName: ' Örnek Öğrenci ', email: ' Ogrenci@EXAMPLE.test ' })
      .expect('Cache-Control', 'no-store')
      .expect(201, { data: { id: 1, fullName: 'Örnek Öğrenci', email, role: 'student' } });

    expect(result.headers['set-cookie']).toBeUndefined();
    expect(records[0].passwordHash).not.toBe(password);
    expect(bcrypt.getRounds(records[0].passwordHash)).toBe(12);
    await expect(bcrypt.compare(password, records[0].passwordHash)).resolves.toBe(true);
  });

  test.each([
    { ...registration, email: 'invalid@' },
    { ...registration, password: 'short' },
    { ...registration, password: 'ü'.repeat(37) },
    { ...registration, password: 'ü'.repeat(12) + '\ud800' },
    { ...registration, fullName: ' ' },
    { ...registration, role: 'advisor' },
    { ...registration, passwordHash: 'unexpected' },
  ])('rejects invalid or extra registration fields (case %#)', async (body) => {
    const result = await request(app).post('/api/auth/register').set('Origin', origin)
      .send(body).expect(400);

    expect(result.body.error.code).toBe('VALIDATION_ERROR');
    expect(User.create).not.toHaveBeenCalled();
  });

  test('maps malformed JSON to a public 400 response', async () => {
    const result = await request(app).post('/api/auth/register').set('Origin', origin)
      .type('json').send('{"email":').expect(400);
    expect(result.body.error.code).toBe('INVALID_JSON');
  });

  test.each([['CR', '\r'], ['LF', '\n'], ['CRLF', '\r\n']])(
    'rejects %s in a new password before creating an account',
    async (_label, newline) => {
      const result = await request(app).post('/api/auth/register').set('Origin', origin)
        .send({ ...registration, password: password + newline }).expect(400);
      expect(result.body.error.code).toBe('VALIDATION_ERROR');
      expect(User.create).not.toHaveBeenCalled();
    },
  );

  test('returns 409 for a conflicting normalized email', async () => {
    putAccount();
    const result = await request(app).post('/api/auth/register').set('Origin', origin)
      .send({ ...registration, email: ' Ogrenci@EXAMPLE.TEST ' }).expect(409);
    expect(result.body.error.code).toBe('EMAIL_EXISTS');
    expect(records).toHaveLength(1);
  });

  test.each(['student', 'advisor'])('logs in as %s and reads the current account', async (role) => {
    putAccount(role);
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').set('Origin', origin)
      .send({ email: ' Ogrenci@EXAMPLE.test ', password })
      .expect(200, { data: { id: 1, fullName: 'Örnek Kullanıcı', email, role } });

    const cookie = login.headers['set-cookie'][0];
    expect(cookie).toMatch(/^academicflow_session=[^;]+/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=1800');
    expect(cookie).not.toMatch(/; Secure\b|; Domain=/i);
    await agent.get('/api/auth/me').expect(200, login.body);
    expect(User.findByPk).toHaveBeenCalledWith(1);
  });

  test('uses the same 401 response for a wrong password and an unknown account', async () => {
    putAccount();
    const bad = await request(app).post('/api/auth/login').set('Origin', origin)
      .send({ email, password: 'invalid password' }).expect(401);
    const missing = await request(app).post('/api/auth/login').set('Origin', origin)
      .send({ email: 'missing@example.test', password }).expect(401);
    expect(missing.body).toEqual(bad.body);
    expect(bad.headers['set-cookie']).toBeUndefined();
  });

  test('keeps the API login contract for a previously stored password containing a newline', async () => {
    putAccount();
    const legacyPassword = password + '\r\n';
    records[0].passwordHash = await bcrypt.hash(legacyPassword, 12);
    await request(app).post('/api/auth/login').set('Origin', origin)
      .send({ email, password: legacyPassword }).expect(200);
  });

  test('denies an unauthenticated request to me', async () => {
    await request(app).get('/api/auth/me').expect(401);
    expect(User.findByPk).not.toHaveBeenCalled();
  });

  test.each([
    ['invalid signature', () => jwt.sign({}, randomBytes(32), {
      subject: '1', issuer: 'academicflow', audience: 'academicflow-web', expiresIn: 1800,
    })],
    ['expired token', () => signedToken({ expiresIn: -1 })],
    ['wrong algorithm', () => signedToken({ algorithm: 'HS384' })],
    ['wrong issuer', () => signedToken({ issuer: 'other' })],
    ['wrong audience', () => signedToken({ audience: 'other' })],
    ['invalid subject', () => signedToken({ subject: '01' })],
    ['no expiry', () => jwt.sign({}, secret, {
      subject: '1', issuer: 'academicflow', audience: 'academicflow-web',
    })],
  ])('rejects a JWT with %s', async (_label, token) => {
    putAccount();
    await request(app).get('/api/auth/me').set('Cookie', `${sessionName}=${token()}`).expect(401);
    expect(User.findByPk).not.toHaveBeenCalled();
  });

  test('applies role authorization to the current database role', async () => {
    putAccount('student');
    const protectedApp = express();
    const authenticate = createAuthenticate(User, createSessions(secret, true));
    protectedApp.get('/advisor', authenticate, requireRole('advisor'), (_req, res) => res.sendStatus(204));
    protectedApp.use(errorHandler);

    const cookie = `${sessionName}=${signedToken({ payload: { role: 'advisor' } })}`;
    await request(protectedApp).get('/advisor').set('Cookie', cookie).expect(403);
    records[0].role = 'advisor';
    await request(protectedApp).get('/advisor').set('Cookie', cookie).expect(204);
    records.length = 0;
    await request(protectedApp).get('/advisor').set('Cookie', cookie).expect(401);
  });

  test.each([
    ['register', 'https://outside.test'],
    ['login', undefined],
    ['logout', 'null'],
    ['logout', 'http://127.0.0.1:8081'],
  ])('rejects POST %s without an allowed Origin (case %#)', async (path, value) => {
    const call = request(app).post(`/api/auth/${path}`);
    if (value !== undefined) call.set('Origin', value);
    const result = await call.send(registration).expect(403);
    expect(result.body.error.code).toBe('INVALID_ORIGIN');
    expect(User.create).not.toHaveBeenCalled();
    expect(User.scope).not.toHaveBeenCalled();
  });

  test('clears the local session cookie and allows repeat logout', async () => {
    putAccount();
    const agent = request.agent(app);
    await agent.post('/api/auth/login').set('Origin', origin).send({ email, password }).expect(200);
    const result = await agent.post('/api/auth/logout').set('Origin', origin).expect(204);
    expect(result.text).toBe('');
    expect(result.headers['set-cookie'][0]).toMatch(/^academicflow_session=;/);
    expect(result.headers['set-cookie'][0]).toContain('Path=/');
    await agent.get('/api/auth/me').expect(401);
    await agent.post('/api/auth/logout').set('Origin', origin).expect(204);
  });

  test('sets Secure on HTTPS login and logout cookies', async () => {
    putAccount();
    const secureApp = makeApp(false);
    const login = await request(secureApp).post('/api/auth/login').set('Origin', 'https://example.test')
      .send({ email, password }).expect(200);
    const logout = await request(secureApp).post('/api/auth/logout').set('Origin', 'https://example.test').expect(204);

    for (const response of [login, logout]) {
      expect(response.headers['set-cookie'][0]).toMatch(/; Secure\b/);
      expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
      expect(response.headers['set-cookie'][0]).toContain('SameSite=Lax');
    }
  });

  test('limits failed logins per IP and normalized email', async () => {
    putAccount();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app).post('/api/auth/login').set('Origin', origin)
        .send({ email, password: 'different password' }).expect(401);
    }

    const blocked = await request(app).post('/api/auth/login').set('Origin', origin)
      .send({ email: ' OGRENCI@example.TEST ', password }).expect(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(User.scope).toHaveBeenCalledTimes(5);
  });

  test('limits invalid login requests by IP before account lookup', async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await request(app).post('/api/auth/login').set('Origin', origin).send({}).expect(400);
    }

    await request(app).post('/api/auth/login').set('Origin', origin).send({ email, password }).expect(429);
    expect(User.scope).not.toHaveBeenCalled();
  });

  test('limits registration requests independently of login attempts', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(app).post('/api/auth/register').set('Origin', origin).send({}).expect(400);
    }

    await request(app).post('/api/auth/register').set('Origin', origin).send(registration).expect(429);
    expect(User.create).not.toHaveBeenCalled();
  });
});
