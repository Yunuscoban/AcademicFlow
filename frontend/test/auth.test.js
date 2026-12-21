import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { AuthError, authApi, authErrorMessage } from '../src/api/auth.js';
import { authenticatedSession, checkingSession, failedSession } from '../src/context/session.js';
import { dashboardPath } from '../src/routes/paths.js';
import { registrationPasswordHint, validateAuthForm } from '../src/validation/auth.js';

const require = createRequire(import.meta.url);
const { readRegistration, readLogin } = require('../../backend/src/validation/auth.validation.js');
const user = { id: 3, fullName: 'Örnek Kullanıcı', email: 'student@example.test', role: 'student' };

function response(data, options) {
  return Response.json(data, options);
}

test('registration normalizes data and excludes confirmation and role from the API payload', () => {
  const password = 'güvenli bir örnek';
  const { data, errors } = validateAuthForm({
    fullName: '  Örnek Öğrenci  ',
    email: ' STUDENT@EXAMPLE.test ',
    password,
    passwordConfirmation: password,
    role: 'advisor',
  }, true);

  assert.deepEqual(errors, {});
  assert.deepEqual(data, { fullName: 'Örnek Öğrenci', email: user.email, password });
  assert.deepEqual(readRegistration(data), data);
});

test('registration validates email, name, minimum length and confirmation independently', () => {
  const values = { fullName: ' ', email: 'user@invalid', password: 'short', passwordConfirmation: 'other' };
  const { errors } = validateAuthForm(values, true);
  assert.deepEqual(Object.keys(errors), ['fullName', 'email', 'password', 'passwordConfirmation']);
});

test('login and registration share the backend 72-byte Unicode boundary', () => {
  const password = 'ü'.repeat(36);
  const values = { fullName: 'Örnek', email: user.email, password, passwordConfirmation: password };

  const registration = validateAuthForm(values, true);
  assert.deepEqual(registration.errors, {});
  assert.deepEqual(readRegistration(registration.data), registration.data);
  assert.deepEqual(readLogin(validateAuthForm(values, false).data), { email: user.email, password });
  assert.ok(validateAuthForm({ ...values, password: password + 'a' }, false).errors.password);
  assert.ok(validateAuthForm({ ...values, password: 'a'.repeat(12) + '\ud800' }, true).errors.password);
});

test('uses the server session identity and same-origin credentials without exposing additional data', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => response({
    data: { ...user, passwordHash: 'ignored', token: 'ignored' },
  }));

  assert.deepEqual(await authApi.me(), user);
  assert.deepEqual(await authApi.login({ email: user.email, password: 'example' }), user);
  const [sessionPath, sessionOptions] = requests.mock.calls[0].arguments;
  const [loginPath, loginOptions] = requests.mock.calls[1].arguments;
  assert.equal(sessionPath, '/api/auth/me');
  assert.equal(sessionOptions.credentials, 'same-origin');
  assert.equal(sessionOptions.cache, 'no-store');
  assert.equal(loginPath, '/api/auth/login');
  assert.equal(loginOptions.method, 'POST');
  assert.equal(loginOptions.credentials, 'same-origin');
  assert.equal(loginOptions.headers.Origin, undefined);
  assert.deepEqual(JSON.parse(loginOptions.body), { email: user.email, password: 'example' });
});

test('rejects malformed identity and unsupported roles instead of opening a protected panel', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response({ data: { ...user, role: 'admin' } }));
  await assert.rejects(authApi.me(), { code: 'UNEXPECTED_RESPONSE' });
  fetchMock.mock.mockImplementation(async () => new Response('<html></html>'));
  await assert.rejects(authApi.me(), { code: 'UNEXPECTED_RESPONSE' });
});

test('maps invalid login, duplicate registration, rate limiting and network failure to safe messages', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    response({ error: { code: 'INVALID_CREDENTIALS', message: 'internal detail' } }, { status: 401 }));

  await assert.rejects(authApi.login({}), (error) => authErrorMessage(error, 'login') === 'E-posta adresi veya parola hatalı.');
  fetchMock.mock.mockImplementation(async () => response({ error: { code: 'EMAIL_EXISTS' } }, { status: 409 }));
  await assert.rejects(authApi.register({}), (error) => authErrorMessage(error, 'register') === 'Bu e-posta adresi zaten kayıtlı.');
  fetchMock.mock.mockImplementation(async () => response({}, { status: 429, headers: { 'Retry-After': '120' } }));
  await assert.rejects(authApi.register({}), (error) => authErrorMessage(error, 'register').includes('2 dakika'));
  fetchMock.mock.mockImplementation(async () => { throw new TypeError('Network failure'); });
  await assert.rejects(authApi.me(), (error) => authErrorMessage(error).startsWith('Sunucuya ulaşılamadı.'));
});

test('logout requires the API 204 and rejects 403 or an unexpected success payload', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.equal(await authApi.logout(), undefined);
  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/auth/logout');
  assert.equal(fetchMock.mock.calls[0].arguments[1].method, 'POST');
  fetchMock.mock.mockImplementation(async () => response({ error: { code: 'INVALID_ORIGIN' } }, { status: 403 }));
  await assert.rejects(authApi.logout(), { status: 403, code: 'INVALID_ORIGIN' });
  fetchMock.mock.mockImplementation(async () => response({ data: user }));
  await assert.rejects(authApi.logout(), { code: 'UNEXPECTED_RESPONSE' });
});

test('only a session 401 becomes a guest, and server roles resolve to their respective dashboards', () => {
  const expired = new AuthError('AUTH_REQUIRED', 401);
  const forbidden = new AuthError('FORBIDDEN', 403);
  const verified = authenticatedSession(user);

  assert.deepEqual(failedSession(checkingSession, expired), { status: 'guest', user: null, notice: null });
  assert.deepEqual(failedSession(verified, expired), { status: 'guest', user: null, notice: 'expired' });
  assert.deepEqual(failedSession(verified, forbidden), { status: 'unavailable', user, error: forbidden });
  assert.equal(dashboardPath('student'), '/dashboard/student');
  assert.equal(dashboardPath('advisor'), '/dashboard/advisor');
});

test('rejects CR and LF for new passwords on both tiers and preserves legacy login validation', () => {
  for (const newline of ['\r', '\n', '\r\n']) {
    const password = 'parola-ornek' + newline;
    const data = { fullName: 'Örnek', email: user.email, password };
    const registration = validateAuthForm({ ...data, passwordConfirmation: password }, true);

    assert.equal(registration.errors.password, 'Yeni parolanız satır sonu içeremez.');
    assert.throws(() => readRegistration(data), { status: 400 });
    assert.deepEqual(readLogin({ email: user.email, password }), validateAuthForm(data, false).data);
  }
});

test('recommends password variety and gives a readable error at the unchanged Unicode byte limit', () => {
  assert.match(registrationPasswordHint, /En az 12 karakter/);
  assert.match(registrationPasswordHint, /önerilir/);
  const password = '🌿'.repeat(18);
  const values = { fullName: 'Örnek', email: user.email, password, passwordConfirmation: password };

  assert.deepEqual(validateAuthForm(values, true).errors, {});
  assert.equal(validateAuthForm({ ...values, password: password + 'a' }, true).errors.password,
    'Bu parola çok uzun. Daha kısa bir parola deneyin.');
});

test('does not require AbortSignal.any or timeout and cleans up after a successful request', async (t) => {
  const nativeAny = t.mock.method(AbortSignal, 'any', () => { throw new Error('Unavailable'); });
  const nativeTimeout = t.mock.method(AbortSignal, 'timeout', () => { throw new Error('Unavailable'); });
  const caller = new AbortController();
  const add = t.mock.method(caller.signal, 'addEventListener');
  const remove = t.mock.method(caller.signal, 'removeEventListener');
  const timer = {};
  const schedule = t.mock.method(globalThis, 'setTimeout', () => timer);
  const clear = t.mock.method(globalThis, 'clearTimeout', () => {});
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response({ data: user }));

  assert.deepEqual(await authApi.me(caller.signal), user);
  assert.equal(nativeAny.mock.callCount(), 0);
  assert.equal(nativeTimeout.mock.callCount(), 0);
  assert.equal(schedule.mock.calls[0].arguments[1], 8000);
  assert.deepEqual(clear.mock.calls[0].arguments, [timer]);
  const [event, listener] = add.mock.calls[0].arguments;
  assert.deepEqual(remove.mock.calls[0].arguments, [event, listener]);
  caller.abort();
  assert.equal(fetchMock.mock.calls[0].arguments[1].signal.aborted, false);
});

test('forwards caller cancellation and removes the timer and listener on fetch failure', async (t) => {
  const caller = new AbortController();
  const timer = {};
  t.mock.method(globalThis, 'setTimeout', () => timer);
  const clear = t.mock.method(globalThis, 'clearTimeout', () => {});
  const remove = t.mock.method(caller.signal, 'removeEventListener');
  const fetchMock = t.mock.method(globalThis, 'fetch', (_path, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));

  const result = authApi.me(caller.signal);
  const rejected = assert.rejects(result, { code: 'NETWORK_ERROR' });
  caller.abort();
  await rejected;

  assert.equal(fetchMock.mock.calls[0].arguments[1].signal.aborted, true);
  assert.deepEqual(clear.mock.calls[0].arguments, [timer]);
  assert.equal(remove.mock.callCount(), 1);
});

test('an already cancelled request creates no timer, listener or network call', async (t) => {
  const caller = new AbortController();
  caller.abort();
  const listener = t.mock.method(caller.signal, 'addEventListener');
  const schedule = t.mock.method(globalThis, 'setTimeout', () => {});
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response({ data: user }));

  await assert.rejects(authApi.me(caller.signal), { code: 'NETWORK_ERROR' });
  assert.equal(listener.mock.callCount(), 0);
  assert.equal(schedule.mock.callCount(), 0);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('the timeout also aborts a stalled response body and releases its resources', async (t) => {
  const caller = new AbortController();
  let expire;
  const timer = {};
  t.mock.method(globalThis, 'setTimeout', (callback) => {
    expire = callback;
    return timer;
  });
  const clear = t.mock.method(globalThis, 'clearTimeout', () => {});
  const remove = t.mock.method(caller.signal, 'removeEventListener');
  let readingBody;
  const bodyStarted = new Promise((resolve) => { readingBody = resolve; });
  t.mock.method(globalThis, 'fetch', async (_path, { signal }) => ({
    status: 200,
    json: () => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('deadline exceeded')), { once: true });
      readingBody();
    }),
  }));

  const result = authApi.me(caller.signal);
  const rejected = assert.rejects(result, { code: 'NETWORK_ERROR' });
  await bodyStarted;
  expire();
  await rejected;

  assert.deepEqual(clear.mock.calls[0].arguments, [timer]);
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(caller.signal.aborted, false);
});
