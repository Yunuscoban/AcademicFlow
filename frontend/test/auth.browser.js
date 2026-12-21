import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { runDashboardScenarios } from './dashboard.browser.js';
import { runFeedbackScenarios } from './feedback.browser.js';
import { runMeetingScenarios } from './meetings.browser.js';
import { runNotificationScenarios } from './notifications.browser.js';
import { runProjectScenarios } from './projects.browser.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const database = 'academicflow_browser_test';
const project = `academicflow-ui-check-${randomBytes(8).toString('hex')}`;
const secret = () => randomBytes(32).toString('hex');
const student = { name: 'Deneme Öğrencisi', email: 'student@example.test', password: secret() };
const advisor = { name: 'Deneme Danışmanı', email: 'advisor@example.test', password: secret() };
const secondAdvisor = { name: 'İkinci Danışman', email: 'second-advisor@example.test', password: secret() };
const dashboardAdvisor = { name: 'Deniz Arslan', email: 'dashboard-advisor@example.test', password: secret() };
const notificationAdvisor = { name: 'Selin Aksoy', email: 'notification-advisor@example.test', password: secret() };

async function availablePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

function compose(env, args, input) {
  const result = spawnSync('docker', ['compose', '-f', 'compose.yaml', '-p', project, ...args], {
    cwd: root,
    env,
    input,
    stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
  });
  assert.equal(result.status, 0, `Isolated Compose command failed (${args[0]}).`);
}

function createAdvisorFixture(env, account) {
  const script = `
    const assert = require('node:assert/strict');
    const { readFileSync } = require('node:fs');
    const { createDatabase } = require('./src/config/database');
    const { defineUser } = require('./src/models/user');
    const { createAuthService } = require('./src/services/auth.service');
    const { readRegistration } = require('./src/validation/auth.validation');
    assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === '${database}');
    (async () => {
      const connection = createDatabase();
      try {
        const input = JSON.parse(readFileSync(0, 'utf8'));
        await createAuthService(defineUser(connection)).createAdvisor(readRegistration(input));
      } finally {
        await connection.close();
      }
    })().catch(() => { console.error('Failed to create the isolated advisor fixture.'); process.exitCode = 1; });
  `;
  compose(env, ['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-e', script],
    JSON.stringify({ fullName: account.name, email: account.email, password: account.password }));
}

function seedPastMeeting(env, projectId, startsAt, endsAt) {
  const script = `
    const assert = require('node:assert/strict');
    const { readFileSync } = require('node:fs');
    const { createDatabase } = require('./src/config/database');
    assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === '${database}');
    (async () => {
      const connection = createDatabase();
      try {
        const fixture = JSON.parse(readFileSync(0, 'utf8'));
        await connection.query(
          "INSERT INTO meetings (project_id, starts_at, ends_at, status, created_at, updated_at) " +
          "VALUES (:projectId, :startsAt, :endsAt, 'approved', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
          { replacements: { projectId: fixture.projectId, startsAt: new Date(fixture.startsAt), endsAt: new Date(fixture.endsAt) } },
        );
      } finally {
        await connection.close();
      }
    })().catch(() => { console.error('Failed to seed an isolated past meeting.'); process.exitCode = 1; });
  `;
  compose(env, ['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-e', script], JSON.stringify({ projectId, startsAt, endsAt }));
}

function luminance(color) {
  const values = color.match(/[\d.]+/g).slice(0, 3).map((component) => Number(component) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

export async function checkInputContrast(page) {
  const colors = await page.locator('.form-input:visible:enabled').evaluateAll((inputs) => inputs.map((input) => {
    const { borderTopColor, backgroundColor } = getComputedStyle(input);
    let parent = input.parentElement;
    while (parent && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent = parent.parentElement;
    const outside = parent ? getComputedStyle(parent).backgroundColor : 'rgb(255, 255, 255)';
    return { id: input.id, borderTopColor, backgrounds: [backgroundColor, outside] };
  }));
  for (const { id, borderTopColor, backgrounds } of colors) {
    for (const background of backgrounds) {
      const tones = [luminance(borderTopColor), luminance(background)];
      const ratio = (Math.max(...tones) + 0.05) / (Math.min(...tones) + 0.05);
      assert(ratio >= 3, `${id}: ${borderTopColor} on ${background} has a ${ratio.toFixed(2)} contrast ratio.`);
    }
  }
}

async function checkLayout(page, name, screenshots) {
  for (const [width, height] of [
    [1920, 1080], [1440, 920], [1366, 768], [1024, 920],
    [768, 920], [390, 844], [360, 800], [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      scale: window.visualViewport.scale,
      pixelRatio: window.devicePixelRatio,
    }));
    assert.equal(layout.scale, 1);
    assert.equal(layout.pixelRatio, 1);
    assert(layout.width <= width, `${name} overflows at ${width}px.`);
    await checkInputContrast(page);
    if (screenshots) {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => { await document.fonts.ready; });
      await page.waitForFunction(() => document.getAnimations().every((animation) => (
        animation.playState === 'finished' || !Number.isFinite(animation.effect?.getComputedTiming().endTime)
      )));
      await page.screenshot({
        path: join(screenshots, `${name}-${width}.png`), animations: 'allow',
        fullPage: true,
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 920 });
}

async function checkFontLicenses(page, base) {
  for (const filename of ['inter-OFL.txt', 'manrope-OFL.txt']) {
    const response = await page.request.get(`${base}/licenses/${filename}`);
    assert.equal(response.status(), 200);
    assert.match(response.headers()['content-type'], /^text\/plain\b/);
    const expected = readFileSync(join(root, 'frontend', 'public', 'licenses', filename));
    assert.deepEqual(await response.body(), expected, `${filename} must be served verbatim from the Docker image.`);
  }
  console.log('Browser: both complete font licenses are served by the production image.');
}

async function checkAuthArtworkContrast(page) {
  for (const [width, height] of [[360, 800], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const regions = await page.locator('.auth-aside-title, .auth-aside-title em, .auth-aside-copy > p:last-child').evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          text: element.textContent,
          color: getComputedStyle(element).color,
          minimum: element.matches('.auth-aside-title, em') ? 3 : 4.5,
          x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        };
      }));
    const copy = page.locator('.auth-aside-copy');
    await copy.evaluate((element) => { element.style.visibility = 'hidden'; });
    let background;
    try {
      background = await page.screenshot();
    } finally {
      await copy.evaluate((element) => { element.style.removeProperty('visibility'); });
    }
    const brightest = await page.evaluate(async ({ png, regions }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const linear = Array.from({ length: 256 }, (_, index) => {
        const channel = index / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return regions.map((region) => {
        let maximum = 0;
        for (let y = Math.ceil(region.y); y < Math.floor(region.y + region.height); y++) {
          for (let x = Math.ceil(region.x); x < Math.floor(region.x + region.width); x++) {
            const index = (y * image.width + x) * 4;
            maximum = Math.max(maximum, 0.2126 * linear[pixels[index]] + 0.7152 * linear[pixels[index + 1]] + 0.0722 * linear[pixels[index + 2]]);
          }
        }
        return maximum;
      });
    }, { png: background.toString('base64'), regions });
    for (let index = 0; index < regions.length; index++) {
      const { text, color, minimum } = regions[index];
      const ratio = (luminance(color) + 0.05) / (brightest[index] + 0.05);
      assert(ratio >= minimum, `${width}px: "${text}" has contrast ${ratio.toFixed(2)}:1 against the artwork.`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 920 });
  console.log('Browser: registration artwork contrast passed at 360 and 1366px.');
}

async function checkNativeFormPost(page, base) {
  const form = page.locator('form');
  assert.equal(await form.evaluate((node) => node.method), 'post');
  const pathname = new URL(page.url()).pathname;
  const isFormUrl = (url) => url.origin === base && url.pathname === pathname;
  await page.route(isFormUrl, (route) => route.fulfill({ status: 204 }));
  try {
    const sent = page.waitForRequest((request) => request.isNavigationRequest()
      && isFormUrl(new URL(request.url())));
    const completed = page.waitForResponse((response) => response.request().isNavigationRequest()
      && isFormUrl(new URL(response.url())));
    await form.evaluate((node) => {
      node.elements.namedItem('password').value = 'native-fallback-sample';
      node.submit();
    });
    const request = await sent;
    assert.equal(request.method(), 'POST');
    assert.equal(new URL(request.url()).search, '');
    assert(new URLSearchParams(request.postData()).get('password') === 'native-fallback-sample');
    await completed;
    await form.locator('input[name="password"]').fill('');
  } finally {
    await page.unroute(isFormUrl);
  }
}

async function checkAbandonedRegistration(page, base, submit) {
  const endpoint = '**/api/auth/register';
  const release = Promise.withResolvers();
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.fulfill({
      status: 201,
      json: { data: { id: 1, fullName: student.name, email: student.email, role: 'student' } },
    }).catch(() => {});
  });
  try {
    const started = page.waitForRequest(endpoint);
    const cancelled = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/auth/register'));
    await submit();
    await started;
    await page.getByRole('link', { name: /^Ana sayfa/ }).click();
    await page.waitForURL(`${base}/`);
    await cancelled;
  } finally {
    release.resolve();
    await page.unroute(endpoint);
  }
  await page.getByRole('heading', { name: 'Tez ve proje danışmanlığı' }).waitFor();
  assert.equal(page.url(), `${base}/`);
}

async function checkSessionRecovery(page, context) {
  const endpoint = '**/api/auth/me';
  await page.route(endpoint, (route) => route.abort('internetdisconnected'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('heading', { name: 'Oturum kontrol edilemedi' }).waitFor();
  await page.unroute(endpoint);

  const release = Promise.withResolvers();
  let rechecks = 0;
  await page.route(endpoint, async (route) => {
    rechecks += 1;
    await release.promise;
    await route.continue();
  });
  try {
    const recovery = page.waitForRequest(endpoint);
    await context.setOffline(true);
    await context.setOffline(false);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await recovery;
  } finally {
    release.resolve();
  }
  await page.getByRole('heading', { name: `Merhaba, ${student.name}` }).waitFor();
  await page.unroute(endpoint);
  assert.equal(rechecks, 1);
}

async function logoutWithPendingCheck(page, base, logout) {
  const endpoint = '**/api/auth/me';
  const previous = await page.request.get(`${base}/api/auth/me`);
  assert.equal(previous.status(), 200);
  const identity = await previous.json();
  const release = Promise.withResolvers();
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.fulfill({ json: identity }).catch(() => {});
  });
  try {
    const started = page.waitForRequest(endpoint);
    const cancelled = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/auth/me'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await started;
    await logout();
    await page.waitForURL('**/login');
    await cancelled;
  } finally {
    release.resolve();
    await page.unroute(endpoint);
  }
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.getByRole('heading', { name: 'Giriş yap' }).waitFor();
  assert.equal(page.url(), `${base}/login`);
}

async function runScenarios(context, base, screenshots) {
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(8000);
  const visible = (text) => page.getByText(text, { exact: true }).waitFor({ state: 'visible' });
  const loginButton = () => page.getByRole('button', { name: 'Giriş yap', exact: true });
  const registerButton = () => page.getByRole('button', { name: 'Öğrenci hesabı oluştur' });
  const logoutButton = () => page.getByRole('button', { name: 'Çıkış yap', exact: true });
  const email = () => page.getByLabel('E-posta adresi', { exact: true });
  const password = () => page.getByLabel('Parola', { exact: true });

  async function fillLogin(account) {
    await email().fill(account.email);
    await password().fill(account.password);
  }

  async function fillRegistration(confirmation = student.password) {
    await page.getByLabel('Ad ve soyad', { exact: true }).fill(student.name);
    await fillLogin(student);
    await page.getByLabel('Parola tekrarı', { exact: true }).fill(confirmation);
  }

  await page.goto(`${base}/dashboard/student`);
  await page.waitForURL('**/login');
  await page.getByRole('heading', { name: 'Giriş yap' }).waitFor();
  assert(await page.evaluate(() => typeof AbortSignal.any === 'undefined'
    && typeof AbortSignal.timeout === 'undefined' && typeof String.prototype.isWellFormed === 'undefined'));
  await checkLayout(page, 'login', screenshots);
  await checkNativeFormPost(page, base);

  let releaseSession;
  const sessionGate = new Promise((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/me', async (route) => {
    await sessionGate;
    await route.continue();
  });
  try {
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await visible('Oturum kontrol ediliyor…');
    assert.equal(await loginButton().count(), 0);
  } finally {
    releaseSession();
  }
  await loginButton().waitFor();
  await page.unroute('**/api/auth/me');

  await page.route('**/api/auth/me', (route) => route.abort('internetdisconnected'));
  await page.goto(`${base}/dashboard`);
  await page.getByRole('heading', { name: 'Oturum kontrol edilemedi' }).waitFor();
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'Tekrar dene' }).click();
  await page.waitForURL('**/login');
  console.log('Browser: anonymous route protection and session-network retry passed.');

  await page.goto(`${base}/login`);
  await page.getByRole('heading', { name: 'Giriş yap' }).waitFor();
  await page.keyboard.press('Tab');
  assert(await page.getByRole('link', { name: 'İçeriğe geç' }).evaluate((link) => link.matches(':focus-visible')));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'main');
  await page.getByRole('link', { name: 'Öğrenci kaydı' }).click();
  await page.getByRole('heading', { name: 'Öğrenci hesabı oluştur' }).waitFor();
  await checkLayout(page, 'register', screenshots);
  await checkAuthArtworkContrast(page);
  await checkFontLicenses(page, base);
  await checkNativeFormPost(page, base);
  await visible('En az 12 karakter kullanın. Harfleri, rakamları ve simgeleri bir arada kullanmanız önerilir.');
  await registerButton().click();
  await page.waitForFunction(() => document.activeElement.id === 'fullName');
  await fillRegistration('eşleşmeyen parola');
  await registerButton().click();
  await visible('Parolanızı aynı şekilde tekrar girin.');
  await page.getByRole('button', { name: 'Parola alanını göster', exact: true }).click();
  assert.equal(await password().getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Parola alanını gizle', exact: true }).click();
  assert.equal(await password().getAttribute('type'), 'password');

  await fillRegistration();
  await checkAbandonedRegistration(page, base, () => registerButton().click());
  await page.goto(`${base}/register`);
  await page.getByRole('heading', { name: 'Öğrenci hesabı oluştur' }).waitFor();

  await fillRegistration();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let registrations = 0;
  await page.route('**/api/auth/register', async (route) => {
    registrations += 1;
    await gate;
    await route.continue();
  });
  try {
    await registerButton().click();
    assert(await page.getByRole('button', { name: 'Hesap oluşturuluyor…' }).isDisabled());
    await page.locator('form').evaluate((form) => form.requestSubmit());
  } finally {
    release();
  }
  await page.waitForURL('**/login');
  await page.unroute('**/api/auth/register');
  assert.equal(registrations, 1);
  await visible('Öğrenci hesabınız oluşturuldu. E-posta adresiniz ve parolanızla giriş yapabilirsiniz.');

  await page.getByRole('link', { name: 'Öğrenci kaydı' }).click();
  await fillRegistration();
  await registerButton().click();
  await visible('Bu e-posta adresi zaten kayıtlı.');
  await page.getByRole('link', { name: 'Giriş yapın' }).click();
  await page.waitForURL('**/login');
  await page.getByRole('heading', { name: 'Giriş yap' }).waitFor();
  console.log('Browser: keyboard navigation, form validation, password visibility, pending submit and real registration conflict passed.');

  await fillLogin({ ...student, password: 'incorrect-password' });
  await loginButton().click();
  await visible('E-posta adresi veya parola hatalı.');

  await fillLogin(student);
  await page.route('**/api/auth/login', (route) => route.abort('internetdisconnected'));
  await loginButton().click();
  await visible('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
  await page.unroute('**/api/auth/login');

  await page.route('**/api/auth/login', (route) => route.fulfill({
    status: 429, headers: { 'Retry-After': '120' }, json: { error: { code: 'TOO_MANY_ATTEMPTS' } },
  }));
  await loginButton().click();
  await visible('Çok fazla deneme yapıldı. Yaklaşık 2 dakika sonra tekrar deneyin.');
  await page.unroute('**/api/auth/login');

  await loginButton().click();
  await page.waitForURL('**/dashboard/student');
  await page.getByRole('heading', { name: `Merhaba, ${student.name}` }).waitFor();
  await visible('Henüz proje yok');
  await checkLayout(page, 'student', screenshots);
  const sessionCookie = (await context.cookies(base)).find((cookie) => cookie.name === 'academicflow_session');
  assert(sessionCookie?.httpOnly && sessionCookie.sameSite === 'Lax', 'Expected HttpOnly and SameSite=Lax.');
  assert(await page.evaluate(() => !localStorage.length && !sessionStorage.length && !document.cookie.includes('academicflow_session')));
  await page.reload();
  await page.getByRole('heading', { name: `Merhaba, ${student.name}` }).waitFor();

  for (const path of ['/login', '/dashboard/advisor']) {
    await page.goto(base + path);
    await page.waitForURL('**/dashboard/student');
  }
  console.log('Browser: real 401 and simulated 429/network feedback, student login, session reload and role routing passed.');

  await page.route('**/api/auth/logout', (route) => route.fulfill({
    status: 403, json: { error: { code: 'INVALID_ORIGIN' } },
  }));
  await logoutButton().click();
  await visible('Çıkış doğrulanamadı. Bu adresten işlem yapılamıyor. Uygulamayı yapılandırılmış adresinden açın.');
  assert(page.url().endsWith('/dashboard/student'));
  await page.unroute('**/api/auth/logout');
  await checkSessionRecovery(page, context);
  await logoutWithPendingCheck(page, base, () => logoutButton().click());
  await page.waitForURL('**/login');
  await visible('Oturumunuz kapatıldı.');
  assert(!(await context.cookies(base)).some((cookie) => cookie.name === 'academicflow_session'));

  await fillLogin(advisor);
  await page.route('**/api/auth/me', (route) => route.abort('internetdisconnected'), { times: 1 });
  await loginButton().click();
  await page.getByRole('heading', { name: 'Oturum kontrol edilemedi' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForURL('**/dashboard/advisor');
  await page.getByRole('heading', { name: `Merhaba, ${advisor.name}` }).waitFor();
  await visible('Henüz proje yok');
  await checkLayout(page, 'advisor', screenshots);
  await page.goto(`${base}/dashboard/student`);
  await page.waitForURL('**/dashboard/advisor');
  await page.goto(base);
  await page.waitForURL('**/dashboard/advisor');
  assert.equal(await page.getByRole('link', { name: 'AcademicFlow' }).getAttribute('href'), '/dashboard/advisor');
  await context.clearCookies({ name: 'academicflow_session' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForURL('**/login');
  await visible('Oturumunuz sona erdi. Devam etmek için yeniden giriş yapın.');
  console.log('Browser: connection recovery, deduplicated checks, logout with a pending check, advisor sign-in recovery and session expiration handling passed.');

  await page.goto(base);
  await page.getByRole('heading', { name: 'Tez ve proje danışmanlığı' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Sistem durumu' }).count(), 0);
  await checkLayout(page, 'home', screenshots);
  const health = await page.request.get(`${base}/api/health`);
  assert.equal(health.status(), 200);
  assert.deepEqual((await health.json()).data, { status: 'ok', database: 'up' });
  console.log('Browser: responsive layouts from 320 to 1920px and backend health passed.');
}

async function main() {
  const port = await availablePort();
  const base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    COMPOSE_DISABLE_ENV_FILE: '1',
    APP_PORT: String(port),
    APP_ORIGINS: base,
    LOCAL_HTTP: 'true',
    DB_NAME: database,
    DB_USER: 'academicflow_browser_user',
    DB_PASSWORD: secret(),
    DB_ROOT_PASSWORD: secret(),
    JWT_SECRET: secret(),
  };
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const profile = mkdtempSync(join(cache, 'academicflow-chrome-'));
  const screenshots = process.env.ACADEMICFLOW_SCREENSHOTS === '1'
    ? mkdtempSync(join(cache, 'academicflow-screens-'))
    : null;
  let context;

  try {
    compose(env, ['up', '-d', '--build', '--wait', '--wait-timeout', '180']);
    createAdvisorFixture(env, advisor);
    createAdvisorFixture(env, secondAdvisor);
    createAdvisorFixture(env, dashboardAdvisor);
    createAdvisorFixture(env, notificationAdvisor);
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome', headless: true, viewport: { width: 1440, height: 920 }, timezoneId: 'America/New_York',
    });
    await context.addInitScript(() => {
      Object.defineProperty(AbortSignal, 'any', { value: undefined });
      Object.defineProperty(AbortSignal, 'timeout', { value: undefined });
      Object.defineProperty(String.prototype, 'isWellFormed', { value: undefined });
    });
    const responses = [];
    context.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/api/auth/')) responses.push(`${path} ${response.status()}`);
    });
    try {
      await runScenarios(context, base, screenshots);
      await runProjectScenarios(context, base, student, advisor, secondAdvisor, screenshots, checkLayout);
      await runMeetingScenarios(context, base, student, advisor, screenshots, checkLayout, (...args) => seedPastMeeting(env, ...args));
      await runFeedbackScenarios(context, base, student, advisor, screenshots, checkLayout);
      await runDashboardScenarios(context, base, dashboardAdvisor, screenshots, checkLayout);
      await runNotificationScenarios(context, base, notificationAdvisor, screenshots, checkLayout);
    } catch (error) {
      console.error(`Recent auth responses: ${responses.slice(-12).join(', ')}`);
      throw error;
    }
    if (screenshots) console.log(`Test screenshots: ${screenshots}`);
  } finally {
    try {
      await context?.close();
      if (realpathSync(profile).startsWith(realpathSync(cache) + sep)) {
        rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
      }
    } finally {
      compose(env, ['down', '--volumes']);
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
