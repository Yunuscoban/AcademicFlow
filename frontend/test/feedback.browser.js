import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'playwright-core';

export async function runFeedbackScenarios(context, base, student, advisor, screenshots, checkLayout) {
  const page = await context.newPage();
  const studentApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const advisorApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  const shown = (text) => page.getByText(text, { exact: true }).waitFor();
  const focused = (locator) => locator.evaluate((node) => node === document.activeElement);
  const draft = () => page.getByLabel('Geri bildirim metni', { exact: true });
  const back = () => link('← Proje detayına dön');
  const historyTitle = () => page.getByRole('heading', { name: 'Geri bildirim geçmişi', exact: true });
  const heading = () => page.getByRole('heading', { name: 'Geri bildirim günlüğü' });
  const key = () => randomBytes(16).toString('hex');
  const loggedPosts = [];

  async function data(response, status = 200) {
    assert.equal(response.status(), status, new URL(response.url()).pathname);
    return response.json();
  }

  async function createProject(title, advisorId) {
    const { data: item } = await data(await studentApi.post('/api/projects', {
      data: { title, description: 'Akademik geri bildirim günlüğü deneme projesi.', advisorId, type: 'thesis' },
    }), 201);
    await data(await advisorApi.patch(`/api/projects/${item.id}/tracking`, { data: { action: 'approve', expectedRevision: item.revision } }));
    return item;
  }

  function endpoint(item) { return `/api/projects/${item.id}/feedback`; }
  function url(item) { return `${base}/projects/${item.id}/feedback`; }
  function requestsFor(item) { return loggedPosts.filter((entry) => new URL(entry.url()).pathname === endpoint(item)); }
  async function add(item, body) {
    return data(await advisorApi.post(endpoint(item), { data: { body }, headers: { 'Idempotency-Key': key() } }), 201);
  }
  async function records(item) { return data(await advisorApi.get(endpoint(item) + '?pageSize=50')); }
  async function complete(item) { await data(await advisorApi.patch(`/api/projects/${item.id}/tracking`, { data: { action: 'complete' } })); }

  async function fromProjectList(title) {
    await link('Projeler').click();
    await page.getByRole('table', { name: 'Proje kayıtları' }).getByRole('link', { name: title, exact: true }).click();
    await link('Geri bildirim günlüğünü aç').click();
    await heading().waitFor();
  }

  async function preview(body) {
    await draft().fill(body);
    await button('Önizle').click();
    await page.getByRole('heading', { name: 'Önizleme', exact: true }).waitFor();
  }

  try {
    await data(await studentApi.post('/api/auth/login', { data: { email: student.email, password: student.password } }));
    const { data: advisorUser } = await data(await advisorApi.post('/api/auth/login', { data: { email: advisor.email, password: advisor.password } }));
    const main = await createProject('Deniz arşivi için saha notları', advisorUser.id);
    const recover = await createProject('Sözlü tarih görüşme dizisi', advisorUser.id);
    const race = await createProject('Kentsel hafıza atlası', advisorUser.id);
    const other = await createProject('Diyalekt araştırması', advisorUser.id);
    await add(other, 'Diğer projenin bağımsız çalışma notu.');
    for (let index = 1; index <= 11; index++) {
      await add(main, `Okuma notu ${index}. Kaynak listesini yöntem bölümündeki örneklerle karşılaştırın.\nBir sonraki aşamada tablo açıklamalarını gözden geçirelim.`);
    }
    page.on('request', (entry) => {
      if (entry.method() === 'POST' && new URL(entry.url()).pathname.endsWith('/feedback')) loggedPosts.push(entry);
    });

    await page.goto(`${base}/dashboard/advisor`);
    await page.getByRole('heading', { name: `Merhaba, ${advisor.name}`, exact: true }).waitFor();
    await fromProjectList(main.title);
    await shown('11 geri bildirim');
    await button('Sonraki').focus();
    await page.keyboard.press('Enter');
    await shown('Sayfa 2 / 2');
    assert(await focused(historyTitle()));
    await button('Önizle').click();
    await shown('Geçerli ve okunabilir bir geri bildirim metni yazın.');
    assert(await focused(draft()));
    await draft().fill('😀'.repeat(16384));
    await shown('65.536 / 65.535 bayt · Sınır aşıldı');
    await button('Önizle').click();
    await shown('Metin 65.535 baytı aşıyor. Göndermeden önce kısaltın.');
    assert.equal(requestsFor(main).length, 0);

    const multilingual = 'Ölçüm düzenini yeniden inceleyelim. \u{1FAEA}\nİkinci satır: العربية, 日本語, e\u0301.\n<b>Düz metin</b>\n' + 'uzunbağlantı'.repeat(25);
    await preview(multilingual);
    await button('Metne dön').click();
    assert(await focused(draft()));
    assert.equal(await draft().getAttribute('aria-invalid'), null);
    await button('Önizle').click();
    assert.equal(await page.locator('.feedback-preview .feedback-body').textContent(), multilingual);
    await checkLayout(page, 'feedback-preview', screenshots);

    const ready = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.route(`**${endpoint(main)}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      ready.resolve(response.status());
      await release.promise;
      await route.fulfill({ response }).catch(() => {});
    });
    try {
      await button('Geri bildirimi gönder').evaluate((node) => { node.click(); node.click(); });
      assert.equal(await ready.promise, 201);
      await button('Gönderiliyor…').waitFor();
      assert.equal(requestsFor(main).length, 1);
      await back().focus();
    } finally {
      release.resolve();
    }
    await shown('Geri bildirim kaydedildi.');
    await shown('12 geri bildirim');
    await shown('Sayfa 1 / 2');
    assert(await focused(back()));
    assert.equal(await draft().getAttribute('aria-invalid'), null);
    const latest = page.locator('.feedback-journal-entry').first();
    assert.equal(await latest.locator('.feedback-body').textContent(), multilingual);
    assert.equal(await latest.locator('b').count(), 0);
    await page.unroute(`**${endpoint(main)}`);
    await checkLayout(page, 'feedback-advisor', screenshots);

    await preview('Sunucu tarafından reddedilen ikinci not.');
    await page.route(`**${endpoint(main)}`, (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_ERROR' } } }) : route.continue());
    await button('Geri bildirimi gönder').click();
    await shown('Bilgileri ve alan sınırlarını kontrol edip tekrar deneyin.');
    assert.equal(await page.getByText('Geri bildirim kaydedildi.', { exact: true }).count(), 0);
    assert.equal((await records(main)).meta.total, 12);
    await draft().fill('');
    await page.unroute(`**${endpoint(main)}`);

    await fromProjectList(recover.title);
    await shown('Henüz geri bildirim yok');
    const recoveredBody = 'Arşiv belgesini karşılaştırın.\nGörüşme fişi ölçüm notu \u{1FAEA}.';
    await preview(recoveredBody);
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('academicflow:feedback-submission:')) throw new DOMException('Quota', 'QuotaExceededError');
        return original.call(this, key, value);
      };
      window.restoreFeedbackStorage = () => { Storage.prototype.setItem = original; };
    });
    const storageError = 'Tarayıcı depolaması kullanılamıyor. Geri bildirim gönderilmedi. Taslağınız uygulama içinde açık sekmede korunuyor.';
    const storageVerified = 'Tarayıcı depolamasına yazma ve okuma doğrulandı.';
    await button('Geri bildirimi gönder').click();
    await shown(storageError);
    assert.equal(requestsFor(recover).length, 0);
    assert.equal(await page.locator('.feedback-preview .feedback-body').textContent(), recoveredBody);
    await checkLayout(page, 'feedback-storage', screenshots);
    await button('Depolamayı tekrar kontrol et').click();
    await shown('Depolamaya yazma ve okuma doğrulanamadı. Erişimi veya boş alanı kontrol edin.');
    assert.equal(await page.getByText(storageVerified, { exact: true }).count(), 0);
    assert.equal(requestsFor(recover).length, 0);
    await back().click();
    await page.waitForURL(`**/projects/${recover.id}`);
    const unloadWarning = page.waitForEvent('dialog').then(async (dialog) => {
      assert.equal(dialog.type(), 'beforeunload');
      await dialog.dismiss();
    });
    await page.close({ runBeforeUnload: true });
    await unloadWarning;
    await fromProjectList(other.title);
    assert.equal(await draft().inputValue(), '');
    await fromProjectList(recover.title);
    assert.equal(await draft().inputValue(), recoveredBody);
    await button('Önizle').click();
    await button('Geri bildirimi gönder').click();
    await shown(storageError);
    await page.evaluate(() => window.restoreFeedbackStorage());
    await button('Depolamayı tekrar kontrol et').click();
    await shown(storageVerified);
    assert.equal(requestsFor(recover).length, 0);

    await page.route(`**${endpoint(recover)}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await data(await route.fetch(), 201);
      await route.abort('failed');
    });
    await button('Geri bildirimi gönder').click();
    await shown('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
    await page.unroute(`**${endpoint(recover)}`);
    const lostKey = requestsFor(recover).at(-1).headers()['idempotency-key'];
    assert.equal((await records(recover)).meta.total, 1);
    for (let index = 1; index <= 10; index++) {
      await add(recover, `İzleme notu ${index}. Birincil kaynakların bağlamını kaydedin.`);
    }
    await complete(recover);

    await page.addInitScript(() => {
      if (window.name !== 'feedback-storage-unavailable') return;
      const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true, get() { throw new DOMException('Blocked', 'SecurityError'); },
      });
      window.addEventListener('restore-feedback-storage', () => {
        if (original) Object.defineProperty(window, 'sessionStorage', original);
        else delete window.sessionStorage;
        window.name = '';
      }, { once: true });
    });
    await page.evaluate(() => { window.name = 'feedback-storage-unavailable'; });
    await page.reload();
    await shown('Proje tamamlandı. Geçmişi okumaya devam edebilirsiniz.');
    await button('Depolamayı tekrar kontrol et').waitFor();
    assert.equal(await button('Önizle').count(), 0);
    await page.evaluate(() => window.dispatchEvent(new Event('restore-feedback-storage')));
    await button('Depolamayı tekrar kontrol et').click();
    assert.equal(await page.locator('.feedback-preview .feedback-body').textContent(), recoveredBody);
    await button('Aynı geri bildirimi tekrar gönder').click();
    await shown('Geri bildirim kaydedildi.');
    await shown('Sayfa 2 / 2');
    await shown('11 geri bildirim');
    assert.equal(requestsFor(recover).at(-1).headers()['idempotency-key'], lostKey);
    assert.equal(await page.locator('.feedback-journal-entry[data-saved="true"] .feedback-body').textContent(), recoveredBody);
    assert.equal((await records(recover)).meta.total, 11);
    assert.equal(await button('Önizle').count(), 0);

    await fromProjectList(race.title);
    const unsent = 'Proje bitmeden önce hazırlanmış taslak.';
    await preview(unsent);
    const raceStarted = Promise.withResolvers();
    const raceRelease = Promise.withResolvers();
    await page.route(`**${endpoint(race)}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      raceStarted.resolve();
      await raceRelease.promise;
      await route.continue().catch(() => {});
    });
    try {
      await button('Geri bildirimi gönder').click();
      await raceStarted.promise;
      await complete(race);
    } finally {
      raceRelease.resolve();
    }
    await shown('Proje tamamlandı. Geçmişi okumaya devam edebilirsiniz.');
    const preserved = page.getByLabel('Korunan taslak', { exact: true });
    assert.equal(await preserved.inputValue(), unsent);
    assert(await preserved.evaluate((node) => node.readOnly));
    assert.equal((await records(race)).meta.total, 0);
    await page.unroute(`**${endpoint(race)}`);

    // Deliver and consume the old response even if route cleanup aborts its signal.
    const expectLateBody = (method) => page.evaluate(({ path, method }) => {
      const fetch = window.fetch;
      window.feedbackLateBody = false;
      window.fetch = async (input, options) => {
        if (new URL(input, location.origin).pathname !== path || (options?.method ?? 'GET') !== method) {
          return fetch(input, options);
        }
        window.fetch = fetch;
        const response = await fetch(input, { ...options, signal: undefined });
        const json = response.json.bind(response);
        response.json = async () => {
          const body = await json();
          window.feedbackLateBody = true;
          return body;
        };
        return response;
      };
    }, { path: endpoint(main), method });
    const waitForLateBody = async () => {
      await page.waitForFunction(() => window.feedbackLateBody === true);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };

    await fromProjectList(main.title);
    const oldNote = 'Diğer ekrana geçerken gönderilen not.';
    await preview(oldNote);
    const oldPosted = Promise.withResolvers();
    const oldRelease = Promise.withResolvers();
    await page.route(`**${endpoint(main)}`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      oldPosted.resolve(response.status());
      await oldRelease.promise;
      await route.fulfill({ response });
    });
    await expectLateBody('POST');
    try {
      await button('Geri bildirimi gönder').click();
      assert.equal(await oldPosted.promise, 201);
      await fromProjectList(other.title);
      await shown('Diğer projenin bağımsız çalışma notu.');
    } finally {
      oldRelease.resolve();
    }
    await waitForLateBody();
    await shown('Diğer projenin bağımsız çalışma notu.');
    assert.equal(await page.getByText('Geri bildirim kaydedildi.', { exact: true }).count(), 0);
    assert.equal(await page.getByText(oldNote, { exact: true }).count(), 0);
    await page.unroute(`**${endpoint(main)}`);

    const oldGet = Promise.withResolvers();
    const getRelease = Promise.withResolvers();
    await page.route((target) => target.pathname === endpoint(main), async (route) => {
      const response = await route.fetch();
      oldGet.resolve(response.status());
      await getRelease.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    await expectLateBody('GET');
    try {
      await fromProjectList(main.title);
      assert.equal(await oldGet.promise, 200);
      await fromProjectList(other.title);
      await shown('Diğer projenin bağımsız çalışma notu.');
    } finally {
      getRelease.resolve();
    }
    await waitForLateBody();
    await shown('Diğer projenin bağımsız çalışma notu.');
    assert.equal(await page.getByText(oldNote, { exact: true }).count(), 0);

    page.once('dialog', async (dialog) => {
      assert.match(dialog.message(), /geri bildirim taslaklarınız/);
      await dialog.accept();
    });
    await button('Çıkış yap').click();
    await page.waitForURL('**/login');
    await page.locator('input[name="email"]').fill(student.email);
    await page.locator('input[name="password"]').fill(student.password);
    await button('Giriş yap').click();
    await page.waitForURL('**/dashboard/student');
    await fromProjectList(recover.title);
    await shown('Tamamlandı');
    await shown('11 geri bildirim');
    assert.equal(await button('Önizle').count(), 0);
    assert.equal(await page.locator('.feedback-entry-content h3').first().textContent(), advisor.name);
    await button('Sonraki').focus();
    await page.keyboard.press('Enter');
    await shown('Sayfa 2 / 2');
    assert(await focused(historyTitle()));
    assert.equal(await page.locator('.feedback-journal-entry .feedback-body').textContent(), recoveredBody);
    await checkLayout(page, 'feedback-student', screenshots);
    assert.equal(page.url(), url(recover));
    console.log('Browser: feedback roles, preview, Unicode and sizing, pagination, focus, storage recovery, lost response, completed project, and stale responses passed.');
  } finally {
    await page.close();
    await studentApi.dispose();
    await advisorApi.dispose();
  }
}
