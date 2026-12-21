import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'playwright-core';
import { istanbulDay, shiftDay } from '../src/workspace/meetings.js';

export async function runDashboardScenarios(context, base, advisor, screenshots, checkLayout) {
  const page = await context.newPage();
  const api = () => request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const studentApi = await api();
  const advisorApi = await api();
  const student = { fullName: 'Selin Kaya', email: 'dashboard-student@example.test', password: randomBytes(24).toString('hex') };
  const dashboard = '**/api/dashboard';
  const note = 'İkinci bölümde saha gözlemlerini yöntem notlarıyla karşılaştırın. Kaynakçayı güncellediğinizde araştırma sorusunu birlikte gözden geçirelim.';
  const text = (value) => page.getByText(value, { exact: true });
  const link = (value) => page.getByRole('link', { name: value, exact: true });
  const section = (name) => page.getByRole('region', { name, exact: true });

  async function result(response, status = 200) {
    assert.equal(response.status(), status, new URL(response.url()).pathname);
    return (await response.json()).data;
  }

  async function enter(account, role) {
    await result(await page.request.post(`${base}/api/auth/login`, { data: { email: account.email, password: account.password }, headers: { Origin: base } }));
    await page.goto(`${base}/dashboard/${role}`);
  }

  try {
    await result(await studentApi.post('/api/auth/register', { data: student }), 201);
    await result(await studentApi.post('/api/auth/login', { data: { email: student.email, password: student.password } }));
    const staff = await result(await advisorApi.post('/api/auth/login', { data: { email: advisor.email, password: advisor.password } }));
    await enter(student, 'student');
    await text('Henüz proje yok').waitFor();
    await checkLayout(page, 'dashboard-empty', screenshots);

    const project = (title) => studentApi.post('/api/projects', {
      data: { title, description: 'Alan araştırmasında toplanan notların değerlendirilmesi.', type: 'thesis', advisorId: staff.id },
    }).then((response) => result(response, 201));
    const track = (item, action, fields) => advisorApi.patch(`/api/projects/${item.id}/tracking`, {
      data: { action, ...fields },
    }).then(result.bind(null));
    const first = await project('Kıyı arşivlerinde sözlü tarih');
    const second = await project('Kent belleği, kamusal mekân ve kıyı mahallelerinin sözlü tarih kayıtları üzerinden dönemsel karşılaştırılması');
    await project('Yerel süreli yayınların sayısallaştırılması');
    const returned = await project('Mahalle haritalarının kaynak incelemesi');
    const done = await project('Görsel kültür için kaynak dizini');
    for (const item of [first, second, done]) await track(item, 'approve', { expectedRevision: item.revision });
    await track(first, 'update_progress', { progress: 65 });
    await track(second, 'update_progress', { progress: 30 });
    await track(returned, 'reject', { expectedRevision: returned.revision, decisionNote: 'Kaynak kapsamını daraltın.' });
    await track(done, 'complete');
    await result(await advisorApi.post(`/api/projects/${first.id}/feedback`, {
      data: { body: note }, headers: { 'Idempotency-Key': randomBytes(16).toString('hex') },
    }), 201);
    const day = shiftDay(istanbulDay(), 3);
    const meeting = (item, start, end) => studentApi.post(`/api/projects/${item.id}/meetings`, {
      data: { startsAt: `${day}T${start}+03:00`, endsAt: `${day}T${end}+03:00` },
      headers: { 'Idempotency-Key': randomBytes(16).toString('hex') },
    }).then((response) => result(response, 201));
    const upcoming = await meeting(first, '11:15', '11:45');
    await result(await advisorApi.patch(`/api/meetings/${upcoming.id}/status`, { data: { action: 'approve' } }));
    await meeting(second, '14:30', '15:00');

    let calls = 0;
    page.on('request', (request) => { if (request.url().endsWith('/api/dashboard')) calls++; });
    await page.reload();
    await text(note).waitFor();
    assert.equal(calls, 1);
    await link('Tüm projeler (5)').waitFor();
    assert.match(await text('Yeniden gönderilebilir').locator('..').innerText(), /1/);
    const agenda = section('Görüşme ajandası');
    await agenda.getByText(/11:15.*11:45/).waitFor();
    await agenda.getByRole('link', { name: '1 onay bekleyen talep' }).waitFor();
    const progress = section('Etkin projelerde ilerleme');
    assert.equal(await progress.getByRole('progressbar').evaluateAll((bars) => bars.map((bar) => bar.value).sort((a, b) => a - b).join(',')), '30,65');
    await checkLayout(page, 'dashboard-student', screenshots);
    await page.setViewportSize({ width: 360, height: 820 });
    const cover = await progress.locator('.dashboard-feature').boundingBox();
    const ring = await progress.locator('.dashboard-ring').boundingBox();
    assert(ring.y >= cover.y && ring.y + ring.height <= cover.y + cover.height,
      'Long project titles must keep progress inside the cover on mobile.');
    assert(ring.x >= cover.x && ring.x + ring.width <= cover.x + cover.width);
    const account = page.locator('.workspace-account-mobile summary');
    const menu = page.locator('.workspace-account-mobile');
    const signOut = page.getByRole('button', { name: 'Çıkış yap', exact: true });
    await account.press('Enter');
    await signOut.waitFor();
    await page.keyboard.press('Tab');
    assert(await signOut.evaluate((node) => document.activeElement === node));
    await page.keyboard.press('Escape');
    assert(await account.evaluate((node) => document.activeElement === node && !node.parentElement.open));
    await signOut.waitFor({ state: 'hidden' });
    await page.keyboard.press('Tab');
    assert(await menu.evaluate((node) => !node.contains(document.activeElement)));

    await account.press('Enter');
    const projects = link('Projeler');
    await projects.focus();
    assert(await menu.evaluate((node) => !node.open));
    assert(await projects.evaluate((node) => document.activeElement === node));
    // Also cover an open disclosure whose trigger did not receive focus.
    await menu.evaluate((node) => { node.open = true; });
    assert(await menu.evaluate((node) => node.open));
    await page.keyboard.press('Escape');
    assert(await projects.evaluate((node) => document.activeElement === node));
    assert(await menu.evaluate((node) => !node.open));

    await account.press('Enter');
    await projects.click();
    await page.waitForURL('**/projects');
    await page.waitForFunction(() => document.activeElement.id === 'main' && !document.querySelector('.workspace-account-mobile').open);
    await signOut.waitFor({ state: 'hidden' });
    await account.press('Enter');
    await signOut.waitFor();
    await page.goBack();
    await page.waitForURL('**/dashboard/student');
    await page.waitForFunction(() => document.activeElement.id === 'main' && !document.querySelector('.workspace-account-mobile').open);
    await text(note).waitFor();
    await account.press('Enter');
    await signOut.waitFor();
    console.log('Browser: mobile account Escape, focus, hidden controls, navigation and back at 360px passed.');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 920 });
    const journal = section('Son danışman notları').getByRole('link', { name: first.title });
    await journal.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(`**/projects/${first.id}/feedback`);
    await text(note).waitFor();

    await page.route(dashboard, (route) => route.abort('internetdisconnected'), { times: 1 });
    await link('Genel bakış').click();
    await text('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.').waitFor();
    await page.getByRole('button', { name: 'Tekrar dene' }).press('Enter');
    await text(note).waitFor();
    await page.route(dashboard, async (route) => {
      const response = await route.fetch();
      const payload = await response.json();
      payload.data.feedback = null;
      await route.fulfill({ response, json: payload });
    }, { times: 1 });
    await page.reload();
    await text('Bazı bilgiler yüklenemedi.').waitFor();
    await link('Tüm projeler (5)').waitFor();
    await text('Geri bildirim bilgileri alınamadı.').waitFor();
    await page.getByRole('button', { name: 'Tekrar dene' }).click();
    await text(note).waitFor();

    const held = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.evaluate(() => {
      const fetch = window.fetch;
      window.dashboardAbortObserved = false;
      window.dashboardBodyObserved = false;
      window.fetch = async (input, options) => {
        if (new URL(input, location.origin).pathname !== '/api/dashboard') return fetch(input, options);
        window.fetch = fetch;
        options.signal.addEventListener('abort', () => { window.dashboardAbortObserved = true; }, { once: true });
        // Deliver the body even after cancellation to exercise the hook's stale-result guard.
        const response = await fetch(input, { ...options, signal: undefined });
        const json = response.json.bind(response);
        response.json = async () => {
          const body = await json();
          window.dashboardBodyObserved = true;
          return body;
        };
        return response;
      };
    });
    await page.route(dashboard, async (route) => {
      const response = await route.fetch();
      held.resolve();
      await release.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    await link('Projeler').click();
    await link('Genel bakış').click();
    await held.promise;
    try {
      await link('Projeler').click();
      await page.waitForFunction(() => window.dashboardAbortObserved);
    } finally {
      release.resolve();
    }
    await page.waitForFunction(() => window.dashboardBodyObserved);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForURL('**/projects');
    assert.equal(await text(note).count(), 0);

    await enter(advisor, 'advisor');
    await link('İncelenecek 1 başvuru').waitFor();
    await link('Öğrenci listesini aç').waitFor();
    assert.equal(await link('Yeni proje').count(), 0);
    await section('Son yazdığınız notlar').getByText(note).waitFor();
    await agenda.getByRole('link', { name: '1 incelenecek görüşme talebi' }).waitFor();
    await checkLayout(page, 'dashboard-advisor', screenshots);
    await agenda.getByRole('link', { name: first.title, exact: true }).click();
    const { searchParams } = new URL(page.url());
    assert.equal(searchParams.get('projectId'), String(first.id));
    assert.equal(searchParams.get('status'), 'approved');
    assert.equal(searchParams.get('week'), day);

    // Another tab replaces the shared cookie while this tab still knows the advisor.
    await result(await page.request.post(`${base}/api/auth/login`, {
      data: { email: student.email, password: student.password }, headers: { Origin: base },
    }));
    const checking = Promise.withResolvers();
    const confirmIdentity = Promise.withResolvers();
    await page.route('**/api/auth/me', async (route) => {
      const response = await route.fetch();
      checking.resolve();
      await confirmIdentity.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    await page.evaluate((privateNote) => {
      let exposed = false;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if ([...record.addedNodes].some((node) => node.textContent?.includes(privateNote))) exposed = true;
        }
      });
      observer.observe(document.querySelector('main'), { childList: true, subtree: true });
      window.finishDashboardIdentityCheck = () => { observer.disconnect(); return exposed; };
    }, note);
    try {
      const loaded = page.waitForResponse((response) => response.url().endsWith('/api/dashboard'));
      await link('Genel bakış').click();
      const response = await loaded;
      assert.equal((await response.json()).data.viewer.role, 'student');
      await checking.promise;
      await page.getByRole('heading', { name: `Merhaba, ${advisor.name}` }).waitFor();
      await text('Oturum kontrol ediliyor…').waitFor();
      assert.equal(await page.getByRole('region', { name: 'Son yazdığınız notlar' }).count(), 0);
      assert.equal(await text(note).count(), 0);
      assert.equal(await link('Tüm projeler (5)').count(), 0);
      assert.equal(await page.evaluate(() => window.finishDashboardIdentityCheck()), false);
    } finally {
      confirmIdentity.resolve();
    }
    await page.waitForURL('**/dashboard/student');
    await section('Son danışman notları').getByText(note).waitFor();
    assert.equal(await page.getByRole('heading', { name: `Merhaba, ${advisor.name}` }).count(), 0);
    console.log('Browser: both dashboards, empty account, progress, feedback, Istanbul agenda, retry, partial load, cancellation and mobile account focus passed.');
  } finally {
    await page.close();
    await studentApi.dispose();
    await advisorApi.dispose();
  }
}
