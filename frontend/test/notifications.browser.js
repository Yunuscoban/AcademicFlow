import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'playwright-core';

export async function runNotificationScenarios(context, base, advisor, screenshots, checkLayout) {
  const page = await context.newPage();
  const client = () => request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const studentApi = await client();
  const advisorApi = await client();
  const student = {
    fullName: 'İpek Güneş Defne Zeynep Elif Selin Naz Yağmur Deniz Yıldız Işık Aksoy Demir Kaya Arslan Yalçın Özdemir',
    email: 'notification-student@example.test',
    password: randomBytes(24).toString('hex'),
  };
  const login = ({ email, password }) => ({ email, password });
  const bell = () => page.getByRole('button', { name: /^Bildirimler/ });
  const text = (value) => page.getByText(value, { exact: true });
  const button = (value) => page.getByRole('button', { name: value, exact: true });
  const link = (value) => page.getByRole('link', { name: value, exact: true });
  const row = (type) => page.locator('.notification-item').filter({ hasText: type });
  const key = () => randomBytes(16).toString('hex');

  async function checkMobileTargets() {
    await page.setViewportSize({ width: 360, height: 800 });
    const heights = await page.locator('.notification-target:visible').evaluateAll((links) =>
      links.map((entry) => entry.getBoundingClientRect().height));
    assert(heights.length > 0 && heights.every((height) => height >= 44), 'Mobile notification targets must be at least 44px high.');
    await page.setViewportSize({ width: 1440, height: 920 });
  }

  async function result(response, status = 200) {
    assert.equal(response.status(), status, new URL(response.url()).pathname);
    return (await response.json()).data;
  }

  async function browserLogin(account) {
    await result(await page.request.post(`${base}/api/auth/login`, { data: login(account), headers: { Origin: base } }));
  }

  async function unread(count, stage = '') {
    try {
      await page.getByRole('button', { name: `Bildirimler, ${count} okunmamış`, exact: true }).waitFor({ timeout: 10000 });
    } catch (failure) {
      const label = await bell().getAttribute('aria-label');
      throw new Error(`${stage} ${page.url()}: expected ${count} unread, received ${label}`, { cause: failure });
    }
  }

  try {
    await result(await studentApi.post('/api/auth/register', { data: student }), 201);
    await result(await studentApi.post('/api/auth/login', { data: login(student) }));
    const identity = await result(await advisorApi.post('/api/auth/login', { data: login(advisor) }));
    await browserLogin(student);
    await page.goto(`${base}/notifications`);
    await text('Henüz bildirim yok.').waitFor();
    await unread(0);
    assert.equal(await page.locator('.notification-badge').count(), 0);

    await page.setViewportSize({ width: 360, height: 800 });
    const account = page.locator('.workspace-account-mobile summary');
    const menu = page.locator('.workspace-account-mobile');
    const signOut = button('Çıkış yap');
    await account.press('Enter');
    await menu.getByText(student.fullName, { exact: true }).waitFor();
    await page.keyboard.press('Tab');
    assert(await signOut.evaluate((node) => node === document.activeElement));
    assert(await menu.evaluate((node) => node.open));
    const popup = await menu.locator('.workspace-account-menu').boundingBox();
    const filter = await button('Okunmamış').boundingBox();
    assert(popup.x < filter.x + filter.width && popup.x + popup.width > filter.x
      && popup.y < filter.y + filter.height && popup.y + popup.height > filter.y,
    'The long-name fixture must reproduce the potential filter overlap.');
    await page.keyboard.press('Tab');
    assert(await button('Tümünü okundu işaretle').evaluate((node) => node === document.activeElement));
    assert(await menu.evaluate((node) => !node.open));
    await signOut.waitFor({ state: 'hidden' });
    await page.keyboard.press('Tab');
    assert(await button('Tümü').evaluate((node) => node === document.activeElement));
    await page.keyboard.press('Tab');
    assert(await button('Okunmamış').evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return document.activeElement === node && node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }));
    await page.keyboard.press('Enter');
    await text('Okunmamış bildirim yok.').waitFor();
    assert(await button('Okunmamış').evaluate((node) => node === document.activeElement));
    await button('Tümü').click();
    await text('Henüz bildirim yok.').waitFor();
    await account.press('Enter');
    await page.keyboard.press('Shift+Tab');
    assert(await menu.evaluate((node) => !node.open));
    assert(await link('Danışmanlar').evaluate((node) => node === document.activeElement));
    await page.setViewportSize({ width: 1440, height: 920 });
    console.log('Browser: long-name mobile account closes on forward and reverse Tab without covering or stealing notification filter focus.');

    const project = async (title) => result(await studentApi.post('/api/projects', {
      data: { title, description: 'Araştırma kapsamı ve kaynakların sistematik incelemesi.', advisorId: identity.id, type: 'thesis' },
    }), 201);
    const active = await project('Kıyı araştırmalarında sözlü tarih ve arşiv kaynaklarının karşılaştırılması');
    const track = (data) => advisorApi.patch(`/api/projects/${active.id}/tracking`, { data }).then((response) => result(response));
    await track({ action: 'approve', expectedRevision: active.revision });
    await browserLogin(advisor);
    await page.clock.install();
    await page.goto(`${base}/dashboard/advisor`);
    await unread(1, 'initial advisor');

    const starts = Date.now() + 4 * 86400000;
    const meeting = await result(await studentApi.post(`/api/projects/${active.id}/meetings`, {
      data: { startsAt: new Date(starts).toISOString(), endsAt: new Date(starts + 1800000).toISOString() },
      headers: { 'Idempotency-Key': key() },
    }), 201);
    let polls = 0;
    page.on('request', (entry) => { if (entry.url().endsWith('/api/notifications/unread-count')) polls++; });
    await page.clock.fastForward(31_000);
    await unread(2);
    assert.equal(polls, 1);
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }));
    await page.clock.fastForward(30_000);
    assert.equal(polls, 1);
    await page.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await unread(2);

    await bell().press('Enter');
    await row('Yeni görüşme talebi').waitFor();
    await page.keyboard.press('Tab');
    assert(await link('Yeni görüşme talebi').evaluate((node) => node === document.activeElement));
    await page.keyboard.press('Escape');
    assert(await bell().evaluate((node) => node === document.activeElement));
    await bell().click();
    await row('Yeni görüşme talebi').waitFor();
    await checkLayout(page, 'notification-panel', screenshots);
    await checkMobileTargets();
    await link('Yeni görüşme talebi').click();
    await page.waitForURL((url) => url.pathname === '/meetings' && url.searchParams.get('projectId') === String(active.id) && url.searchParams.get('view') === 'list');
    await bell().click();
    await link('Tüm bildirimleri gör').click();
    await page.waitForURL('**/notifications');
    await button('Okunmamış').click();
    await row('Yeni görüşme talebi').getByRole('button', { name: 'Yeni görüşme talebi, okundu işaretle' }).press('Enter');
    await row('Yeni görüşme talebi').waitFor({ state: 'hidden' });
    await unread(1, 'after marking one');
    assert(await page.getByRole('heading', { name: 'Bildirim geçmişi' }).evaluate((node) => node === document.activeElement));
    await button('Okunan').click();
    await row('Yeni görüşme talebi').getByText('Okundu', { exact: true }).waitFor();
    await button('Tümü').click();
    await row('Yeni proje başvurusu').waitFor();
    await checkLayout(page, 'notification-history', screenshots);
    await checkMobileTargets();
    await button('Okunan').click();

    await result(await advisorApi.patch(`/api/meetings/${meeting.id}/status`, { data: { action: 'approve' } }));
    for (let value = 1; value <= 9; value++) await track({ action: 'update_progress', progress: value });
    await result(await advisorApi.post(`/api/projects/${active.id}/feedback`, {
      data: { body: 'İkinci taslağın kaynaklarını inceleyelim.' }, headers: { 'Idempotency-Key': key() },
    }), 201);
    const discarded = await project('Silinecek özel proje başlığı');
    assert.equal((await studentApi.delete(`/api/projects/${discarded.id}`)).status(), 204);
    await button('Tümü').click();
    const unavailable = row('Bildirim hedefi kullanılamıyor');
    await unavailable.waitFor();
    await unread(2, 'advisor before replacing cookie');
    assert.equal(await unavailable.getByRole('link').count(), 0);
    assert.equal(await text(discarded.title).count(), 0);

    // Replace the browser's cookie while the current document still displays the advisor.
    await browserLogin(student);
    const rejected = page.waitForResponse((response) => response.url().endsWith('/api/notifications/read-all') && response.status() === 409);
    await button('Tümünü okundu işaretle').click();
    const denied = await rejected;
    assert.equal((await denied.json()).error.code, 'NOTIFICATION_SESSION_CHANGED');
    await unread(12);
    await link('Görüşme talebiniz onaylandı').waitFor({ state: 'hidden' });
    assert.equal(await text('Bildirim hedefi kullanılamıyor').count(), 0);
    await text('12 bildirim').waitFor();
    await checkLayout(page, 'notification-pagination', screenshots);
    await button('Sonraki').press('Enter');
    await text('Sayfa 2 / 2').waitFor();
    await link('Proje başvurunuz onaylandı').waitFor();
    await link('Görüşme talebiniz onaylandı').waitFor();
    await button('Önceki').click();
    await link('Yeni danışman geri bildirimi').click();
    await page.waitForURL(`**/projects/${active.id}/feedback`);
    await text('İkinci taslağın kaynaklarını inceleyelim.').waitFor();

    await page.route('**/api/notifications', (route) => route.abort('internetdisconnected'), { times: 1 });
    await bell().click();
    await text('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.').waitFor();
    await button('Tekrar dene').click();
    await row('Proje ilerlemesi güncellendi').first().waitFor();
    await link('Tüm bildirimleri gör').click();
    await button('Okunmamış').click();
    await text('12 bildirim').waitFor();
    await page.route('**/api/notifications/read-all', async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await track({ action: 'update_progress', progress: 45 });
      await route.abort('failed');
    }, { times: 1 });
    await button('Tümünü okundu işaretle').click();
    const writeError = 'Okuma işlemi doğrulanamadı. Güncel durumu kontrol edip gerekirse tekrar deneyin.';
    await page.locator('.notification-history').getByText(writeError, { exact: true }).waitFor();
    await unread(1, 'after lost response');
    await text('1 bildirim').waitFor();
    assert.equal(await row('Proje ilerlemesi güncellendi').count(), 1);

    // Open both views, then keep the confirmed bulk response and /me response in flight.
    await bell().click();
    const preview = page.getByRole('region', { name: 'Son bildirimler' });
    await preview.getByText(writeError, { exact: true }).waitFor();
    assert.equal(await page.getByRole('alert').filter({ hasText: writeError }).count(), 1);
    const previewLink = preview.getByRole('link', { name: 'Proje ilerlemesi güncellendi' }).first();
    await previewLink.waitFor();
    await previewLink.focus();
    await page.evaluate(() => {
      const fetch = window.fetch;
      const holds = new Map(['/api/notifications/read-all', '/api/auth/me'].map((path) => [path, Promise.withResolvers()]));
      window.fetch = async (input, options) => {
        const path = new URL(input, location.href).pathname;
        const hold = holds.get(path);
        holds.delete(path);
        const response = await fetch(input, options);
        if (hold) {
          await hold.promise;
          if (options.signal.aborted) throw options.signal.reason;
        }
        return response;
      };
      const releases = new Map(holds);
      window.releaseNotificationResponse = (path) => releases.get(path).resolve();
    });
    let reads = 0;
    let checks = 0;
    let writes = 0;
    const record = (entry) => {
      if (entry.method() === 'GET' && new URL(entry.url()).pathname.startsWith('/api/notifications')) reads++;
      if (entry.method() === 'PATCH' && entry.url().endsWith('/api/notifications/read-all')) writes++;
      if (entry.url().endsWith('/api/auth/me')) checks++;
    };
    page.on('request', record);
    let readsAtWrite;
    let latest;
    let revalidation;
    try {
      const bulkResponse = page.waitForResponse('**/api/notifications/read-all');
      await button('Tümünü okundu işaretle').evaluate((node) => node.click());
      assert.equal((await bulkResponse).status(), 200);
      await track({ action: 'update_progress', progress: 46 });
      const unreadAfterWrite = await result(await studentApi.get('/api/notifications?status=unread'));
      assert.equal(unreadAfterWrite.length, 1, 'the new notification committed while the bulk response was delayed');
      [latest] = unreadAfterWrite;
      readsAtWrite = reads;
      const sessionResponse = page.waitForResponse('**/api/auth/me');
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert.equal((await sessionResponse).status(), 200);
      await page.evaluate(async () => {
        window.releaseNotificationResponse('/api/auth/me');
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.equal(checks, 1, 'focus and visibility shared the same session check');
      assert.equal(reads, readsAtWrite, 'session verification did not read while the write was pending');
      assert(await previewLink.evaluate((node) => document.activeElement === node), 'preview focus survived the session check');
      await text('1 bildirim').waitFor();
      revalidation = page.waitForResponse('**/api/notifications?status=unread&includePreview=1');
    } finally {
      await page.evaluate(() => window.releaseNotificationResponse('/api/notifications/read-all'));
    }
    await text('1 bildirim okundu olarak işaretlendi.').waitFor({ state: 'attached' });
    assert.equal(writes, 1);
    const { data, meta, preview: recent } = await (await revalidation).json();
    assert.equal(meta.unreadTotal, 1);
    assert.deepEqual(data.map(({ id }) => id), [latest.id]);
    assert.deepEqual(recent.filter(({ readAt }) => readAt === null).map(({ id }) => id), [latest.id]);
    await unread(1, 'after same-account confirmation and concurrent publication');
    await page.waitForFunction(() => document.querySelector('.notification-preview')?.querySelectorAll('[data-unread="true"]').length === 1);
    await text('1 bildirim').waitFor();
    assert.equal(reads, readsAtWrite + 1);
    page.off('request', record);
    await page.keyboard.press('Escape');
    await button('Tümünü okundu işaretle').click();
    await unread(0);
    await text('Okunmamış bildirim yok.').waitFor();

    const delayed = Promise.withResolvers();
    const release = Promise.withResolvers();
    const delivered = Promise.withResolvers();
    await page.route('**/api/notifications?status=read', async (route) => {
      const response = await route.fetch();
      delayed.resolve();
      try { await release.promise; await route.fulfill({ response }); }
      catch { /* Account changed and the old request was cancelled. */ }
      finally { delivered.resolve(); }
    }, { times: 1 });
    await button('Okunan').click();
    await delayed.promise;
    try {
      await browserLogin(advisor);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.locator('.workspace-account-desktop .workspace-identity').getByText(advisor.name, { exact: true }).waitFor();
    } finally { release.resolve(); }
    await delivered.promise;
    await unread(2);
    await row('Yeni görüşme talebi').waitFor();
    assert.equal(await link('Proje başvurunuz onaylandı').count(), 0);

    // The recipient already has the destination open when the other user acts.
    await browserLogin(student);
    await page.goto(`${base}/projects/${active.id}`);
    await text('%46').waitFor();
    await track({ action: 'update_progress', progress: 47 });
    await bell().click();
    await link('Proje ilerlemesi güncellendi').first().press('Enter');
    await text('%47').waitFor({ timeout: 5000 });
    assert(await page.getByRole('main').evaluate((node) => document.activeElement === node));

    await page.goto(`${base}/projects/${active.id}/feedback`);
    await text('1 geri bildirim').waitFor();
    const body = 'Son bölümde kullandığınız arşiv kayıtlarının tarihlerini ekleyin.';
    await result(await advisorApi.post(`/api/projects/${active.id}/feedback`, {
      data: { body }, headers: { 'Idempotency-Key': key() },
    }), 201);
    await bell().click();
    await link('Yeni danışman geri bildirimi').first().click();
    await text(body).waitFor({ timeout: 5000 });
    await text('2 geri bildirim').waitFor();

    await page.goto(`${base}/meetings?projectId=${active.id}&view=list`);
    const entry = page.locator(`[data-meeting-id="${meeting.id}"]`);
    await entry.getByText('Onaylandı').waitFor();
    await result(await advisorApi.patch(`/api/meetings/${meeting.id}/status`, {
      data: { action: 'cancel', decisionNote: 'Saha ziyareti ertelendi.' },
    }));
    await bell().click();
    await link('Görüşme iptal edildi').click();
    await entry.getByText('İptal edildi').waitFor({ timeout: 5000 });
    console.log('Browser: notifications refreshed the open project, feedback journal and meeting list.');
    console.log('Browser: notification delivery, polling, read state, routing, pagination, focus, lost responses and account isolation passed.');
  } finally {
    await page.close();
    await studentApi.dispose();
    await advisorApi.dispose();
  }
}
