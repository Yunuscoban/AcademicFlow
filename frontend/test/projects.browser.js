import assert from 'node:assert/strict';
import { request } from 'playwright-core';

export async function runProjectScenarios(context, base, student, advisor, secondAdvisor, screenshots, checkLayout) {
  const page = await context.newPage();
  const studentApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const advisorApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const dialog = () => page.getByRole('dialog');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  const heading = (name) => page.getByRole('heading', { name, exact: true });
  const visible = (text) => page.getByText(text, { exact: true }).waitFor();
  const focused = (locator) => locator.evaluate((element) => element === document.activeElement);
  const search = () => page.getByLabel('Başlığa göre ara');

  async function login(account, role) {
    await page.goto(`${base}/login`);
    await page.locator('input[name="email"]').fill(account.email);
    await page.locator('input[name="password"]').fill(account.password);
    await button('Giriş yap').click();
    await page.waitForURL(`**/dashboard/${role}`);
    await heading(`Merhaba, ${account.name}`).waitFor();
  }

  async function logout() {
    await button('Çıkış yap').click();
    await page.waitForURL('**/login');
  }

  async function json(response, status = 200) {
    assert.equal(response.status(), status, `${response.url()} unexpected response`);
    return (await response.json()).data;
  }

  async function submitAction(label, waitFor) {
    await button(label).click();
    await dialog().getByRole('button', { name: label, exact: true }).click();
    await visible(waitFor);
  }

  try {
    await page.goto(`${base}/projects`);
    await page.waitForURL('**/login');
    await login(student, 'student');
    await visible('Henüz proje yok');
    const overviewHeading = heading(`Merhaba, ${student.name}`);
    const headingStyle = await overviewHeading.evaluate((element) => {
      const style = getComputedStyle(element.closest('.workspace-heading'));
      return { opacity: style.opacity, animationName: style.animationName };
    });
    assert.deepEqual(headingStyle, { opacity: '1', animationName: 'none' });
    await page.keyboard.press('Tab');
    await link('Yeni proje').focus();
    assert(await link('Yeni proje').evaluate((element) => element.matches(':focus-visible')));
    await page.keyboard.press('Tab');
    assert(await link('Danışmanları incele').evaluate((element) => element === document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForURL('**/advisors');
    await link('Projeler').click();
    await visible('Henüz proje yok');
    await checkLayout(page, 'project-empty', screenshots);
    const loading = Promise.withResolvers();
    await page.route('**/api/projects', async (route) => {
      await loading.promise;
      await route.continue();
    }, { times: 1 });
    try {
      await page.reload();
      await page.getByText('Yükleniyor…', { exact: true }).waitFor();
      await checkLayout(page, 'project-loading', screenshots);
    } finally {
      loading.resolve();
    }
    await visible('Henüz proje yok');
    await page.route('**/api/projects', (route) => route.abort('internetdisconnected'), { times: 1 });
    await page.reload();
    await visible('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
    await checkLayout(page, 'project-error', screenshots);
    await button('Tekrar dene').click();
    await visible('Henüz proje yok');
    await link('Danışmanlar').click();
    await page.getByRole('list', { name: 'Danışman listesi' }).getByText(advisor.name).waitFor();
    await checkLayout(page, 'advisor-directory', screenshots);

    await link('Projeler').click();
    await link('Yeni proje').click();
    await page.getByLabel('Danışman', { exact: true }).getByRole('option', { name: advisor.name }).waitFor({ state: 'attached' });
    await checkLayout(page, 'project-new', screenshots);
    await button('Başvuruyu gönder').click();
    await visible('1–200 karakterli bir başlık girin.');
    assert(await page.getByLabel('Proje başlığı').evaluate((element) => element === document.activeElement));
    const title = 'Kıyı ekosistemleri için açık veri arşivi';
    const description = 'Bu tez, kıyı gözlemlerini bir araya getirerek erişilebilir bir veri arşivi tasarlamayı amaçlıyor. İlk aşamada istasyon verileri karşılaştırılacak, ardından örnek veri setinin görselleştirmesi hazırlanacak.';
    async function fillApplication() {
      await page.getByLabel('Proje başlığı').fill(title);
      await page.getByLabel('Proje türü').selectOption('thesis');
      await page.getByLabel('Danışman', { exact: true }).selectOption({ label: advisor.name });
      await page.getByLabel('Açıklama').fill(description);
    }
    await json(await studentApi.post('/api/auth/login', { data: { email: student.email, password: student.password } }));
    async function projectTotal() {
      const response = await studentApi.get(`/api/projects?q=${encodeURIComponent(title)}`);
      assert.equal(response.status(), 200);
      return (await response.json()).meta.total;
    }

    const postRequests = [];
    page.on('request', (candidate) => {
      if (candidate.method() === 'POST' && candidate.url().endsWith('/api/projects')) postRequests.push(candidate);
    });
    async function assertStorageFailure(requestCount, projectCount) {
      await button('Başvuruyu gönder').click();
      await page.getByRole('alert').filter({ hasText: 'Tarayıcı depolaması kullanılamıyor. Başvuru gönderilmedi, taslağınız korundu.' }).waitFor();
      assert.equal(await page.getByLabel('Proje başlığı').inputValue(), title);
      assert.equal(await page.getByLabel('Açıklama').inputValue(), description);
      assert.equal(await page.getByLabel('Proje türü').inputValue(), 'thesis');
      assert.equal(await page.getByLabel('Danışman', { exact: true }).locator('option:checked').textContent(), advisor.name);
      assert.equal(await projectTotal(), projectCount);
      assert.equal(postRequests.length, requestCount);
    }

    const quotaSlot = 'academicflow:test-quota';
    const quotaError = await page.evaluate((slot) => {
      // Fill Chrome's real quota while leaving any existing entries intact.
      let min = 0;
      let max = 10 * 1024 * 1024;
      while (min < max) {
        const length = Math.ceil((min + max) / 2);
        try {
          sessionStorage.setItem(slot, 'x'.repeat(length));
          min = length;
        } catch (error) {
          if (error.name !== 'QuotaExceededError') throw error;
          max = length - 1;
        }
      }
      try { sessionStorage.setItem(slot, 'x'.repeat(min + 1)); }
      catch (error) { return error.name; }
    }, quotaSlot);
    assert.equal(quotaError, 'QuotaExceededError');
    await fillApplication();
    await assertStorageFailure(0, 0);
    await page.reload();
    await fillApplication();
    await assertStorageFailure(0, 0);
    await page.evaluate((slot) => sessionStorage.removeItem(slot), quotaSlot);

    let submissions = 0;
    let firstKey;
    let created;
    const release = Promise.withResolvers();
    await page.route('**/api/projects', async (route) => {
      submissions += 1;
      await release.promise;
      firstKey = route.request().headers()['idempotency-key'];
      const response = await route.fetch();
      created = await json(response, 201);
      await route.abort('failed');
    }, { times: 1 });
    try {
      await button('Başvuruyu gönder').click();
      assert(await button('Kaydediliyor…').isDisabled());
      await page.locator('form').evaluate((form) => form.requestSubmit());
    } finally {
      release.resolve();
    }
    await visible('Başvurunun sonucu doğrulanamadı. Aynı bilgilerle tekrar göndererek sonucu kontrol edin.');
    assert.equal(submissions, 1);
    assert.match(firstKey, /^[0-9a-f]{32}$/);
    assert(created.id);
    await page.reload();
    await visible('Önceki başvurunun sonucu doğrulanmadı. Proje listenizi kontrol edin veya aynı bilgileri yeniden gönderin.');
    await fillApplication();
    await page.evaluate(() => {
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true,
        get() { throw new DOMException('Storage access denied', 'SecurityError'); },
      });
    });
    await assertStorageFailure(1, 1);
    await page.reload();
    await fillApplication();
    const retry = page.waitForRequest((candidate) => candidate.method() === 'POST' && candidate.url().endsWith('/api/projects'));
    await button('Başvuruyu gönder').click();
    assert.equal((await retry).headers()['idempotency-key'], firstKey);
    await heading(title).waitFor();
    await visible('Başvuru oluşturuldu.');
    await checkLayout(page, 'project-detail-student', screenshots);
    const path = new URL(page.url()).pathname;
    assert.equal(path, `/projects/${created.id}`);
    await json(await advisorApi.post('/api/auth/login', { data: { email: advisor.email, password: advisor.password } }));
    assert.equal(await projectTotal(), 1);
    console.log('Browser: full storage quota and denied storage blocked all unsafe sends, including the retry of a committed project.');
    await link('Projeyi düzenle').click();
    await page.getByLabel('Açıklama').waitFor();
    await checkLayout(page, 'project-edit', screenshots);
    const editedDescription = `${description}\n\nÖrnek kayıtlar yıllara göre gruplandırılacak.`;
    await page.getByLabel('Açıklama').fill(editedDescription);
    await json(await studentApi.patch(`/api${path}`, { data: { type: 'graduation_project' } }));
    const editRequest = page.waitForRequest((candidate) => candidate.method() === 'PATCH' && candidate.url().endsWith(path));
    await button('Değişiklikleri kaydet').click();
    assert.deepEqual((await editRequest).postDataJSON(), { description: editedDescription });
    await visible('Proje güncellendi.');
    assert.equal((await json(await studentApi.get(`/api${path}`))).type, 'graduation_project');
    await link('Genel bakış').click();
    await visible('Yeniden gönderilecek başvuru yok.');
    await checkLayout(page, 'dashboard-single-project', screenshots);

    const { advisorId } = await json(await studentApi.get(`/api${path}`));
    const samples = ['Kent arşivlerinde sayısal belgeleme', 'Kampüste erişilebilir yön bulma', 'İklim ve tarımsal gözlem',
      'Yerel kütüphane kullanımı', 'Tarihî yapılarda ses ölçümü', 'Koleksiyonlar için açık katalog',
      'Kentsel gölge haritaları', 'Matematik eğitiminde açık materyal', 'Dijital haritalarla bölge tarihi',
      'Marmara kıyılarında sıcaklık eğilimleri', 'Yağmur suyu toplama sistemleri'];
    const fixtures = [];
    for (const [index, name] of samples.entries()) {
      fixtures.push(await json(await studentApi.post('/api/projects', {
        data: { title: name, description, advisorId, type: index % 2 ? 'thesis' : 'graduation_project' },
      }), 201));
    }
    for (const item of fixtures.slice(-3)) {
      await json(await advisorApi.patch(`/api/projects/${item.id}/tracking`, { data: { action: 'approve', expectedRevision: item.revision } }));
    }
    await json(await advisorApi.patch(`/api/projects/${fixtures.at(-1).id}/tracking`, { data: { action: 'update_progress', progress: 45 } }));
    await json(await advisorApi.patch(`/api/projects/${fixtures.at(-2).id}/tracking`, { data: { action: 'complete' } }));
    await json(await advisorApi.patch(`/api/projects/${fixtures[0].id}/tracking`, {
      data: { action: 'reject', expectedRevision: fixtures[0].revision, decisionNote: 'Arşiv kapsamını ayrıntılandırın.' },
    }));
    await page.route('**/api/dashboard', async (route) => {
      const response = await route.fetch();
      const payload = await response.json();
      payload.data.projects = null;
      await route.fulfill({ response, json: payload });
    }, { times: 1 });
    await page.reload();
    await visible('Başvuru bilgileri alınamadı.');
    await visible('Yaklaşan onaylı görüşme yok.');
    await button('Tekrar dene').click();
    await link('Yeniden gönderilebilecek 1 başvuru').waitFor();
    await link('Tüm projeler (12)').waitFor();
    await checkLayout(page, 'overview-student', screenshots);
    await link('Yeniden gönderilebilecek 1 başvuru').click();
    await page.waitForURL('**/projects?status=rejected');
    await link(samples[0]).waitFor();
    await link('Projeler').click();
    await visible('12 proje');
    await checkLayout(page, 'project-list-student', screenshots);
    assert.equal(await page.locator('.project-table tbody tr').count(), 10);
    const resultsHeading = heading('Proje sonuçları');
    await button('Sonraki').press('Enter');
    await page.waitForURL('**/projects?page=2');
    await link(title).waitFor();
    assert(await focused(resultsHeading));
    await page.keyboard.press('Tab');
    assert(await focused(link(samples[0])));
    await button('Önceki').press('Enter');
    await page.waitForURL('**/projects');
    await link('Yağmur suyu toplama sistemleri').waitFor();
    assert(await focused(resultsHeading));

    const slowSearch = (url) => url.pathname === '/api/projects' && url.searchParams.get('q') === 'Yerel kütüphane';
    const finishSearch = Promise.withResolvers();
    const slowFinished = Promise.withResolvers();
    await page.route(slowSearch, async (route) => {
      try {
        const response = await route.fetch();
        await finishSearch.promise;
        await route.fulfill({ response });
      } catch {
        // Navigating to new filters aborts the original request.
      } finally {
        slowFinished.resolve();
      }
    });
    try {
      const slowStarted = page.waitForRequest((candidate) => slowSearch(new URL(candidate.url())));
      await search().fill('Yerel kütüphane');
      await search().press('Enter');
      await slowStarted;
      await visible('Yükleniyor…');
      assert(await focused(search()));
      await search().fill('Marmara');
      await search().press('Enter');
      await link('Marmara kıyılarında sıcaklık eğilimleri').waitFor();
      assert(await focused(search()));
    } finally {
      finishSearch.resolve();
      await page.unroute(slowSearch);
    }
    await slowFinished.promise;
    assert.equal(await link('Yerel kütüphane kullanımı').count(), 0);
    await search().fill('İklim');
    await page.getByLabel('Tür', { exact: true }).selectOption('graduation_project');
    await page.getByLabel('Durum', { exact: true }).selectOption('pending');
    const filteredResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/projects' && url.searchParams.get('q') === 'İklim';
    });
    await button('Uygula').press('Enter');
    const result = await filteredResponse;
    const filteredPayload = await result.json();
    assert.equal(result.status(), 200, new URL(result.url()).search);
    assert.equal(filteredPayload.meta.total, 1, new URL(result.url()).search);
    await visible('1 proje');
    assert(await focused(button('Uygula')));
    await link('İklim ve tarımsal gözlem').click();
    await heading('İklim ve tarımsal gözlem').waitFor();
    await button('Projeyi sil').click();
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'hidden' });
    assert(await button('Projeyi sil').evaluate((element) => element === document.activeElement));
    await submitAction('Projeyi sil', 'Proje silindi.');
    await visible('Eşleşen proje bulunamadı');
    await button('Filtreleri temizle').press('Enter');
    await visible('11 proje');
    assert(await focused(resultsHeading));
    await logout();

    await login(advisor, 'advisor');
    await page.goto(`${base}/projects/new`);
    await page.waitForURL('**/dashboard/advisor');
    await link('İncelenecek 7 başvuru').waitFor();
    await link('Tüm projeler (11)').waitFor();
    assert.equal(await link('Yeni proje').count(), 0);
    await checkLayout(page, 'overview-advisor', screenshots);
    await link('İncelenecek 7 başvuru').click();
    await page.waitForURL('**/projects?status=pending');
    await visible('7 proje');
    await link('Projeler').click();
    await visible('11 proje');
    await checkLayout(page, 'project-list-advisor', screenshots);
    await page.goto(base + path);
    await heading(title).waitFor();
    await checkLayout(page, 'project-detail-advisor', screenshots);
    await page.setViewportSize({ width: 320, height: 640 });
    const summary = await page.locator('.project-document .project-text').first().boundingBox();
    const decision = await button('Başvuruyu onayla').boundingBox();
    const dock = await page.locator('.workspace-nav').boundingBox();
    assert(decision.y + decision.height <= dock.y, 'The bottom navigation must not cover the approval button.');
    assert(decision.y + decision.height <= summary.y, 'Project decisions must precede the summary on mobile.');
    assert(decision.height >= 44);
    await page.setViewportSize({ width: 1440, height: 920 });
    const reviewed = await json(await advisorApi.get(`/api${path}`));
    const updatedDescription = 'Güncel kapsam: Kıyı izleme verileri mevsimlere göre karşılaştırılacak.';
    await json(await studentApi.patch(`/api${path}`, { data: { description: updatedDescription } }));
    await button('Başvuruyu onayla').click();
    const oldDecision = page.waitForRequest((candidate) => candidate.url().endsWith(`${path}/tracking`));
    await dialog().getByRole('button', { name: 'Başvuruyu onayla', exact: true }).click();
    assert.equal((await oldDecision).postDataJSON().expectedRevision, reviewed.revision);
    await visible('Başvuru siz incelerken değişti. Güncel ayrıntıları inceleyip yeniden karar verin.');
    await visible(updatedDescription);
    await checkLayout(page, 'project-revision-conflict', screenshots);
    assert.equal((await json(await advisorApi.get(`/api${path}`))).status, 'pending');
    await button('Başvuruyu reddet').click();
    await dialog().getByRole('button', { name: 'Başvuruyu reddet', exact: true }).click();
    await visible('Ret gerekçesini yazın.');
    const reason = 'Ölçüm sıklığını ve örnekleme dönemini açıklayın.';
    await page.getByLabel('Ret gerekçesi').fill(reason);
    await dialog().getByRole('button', { name: 'Başvuruyu reddet', exact: true }).click();
    await visible('Başvuru reddedildi.');
    await logout();

    await login(student, 'student');
    await page.goto(base + path);
    await visible(reason);
    await submitAction('Yeniden gönder', 'Başvuru yeniden gönderildi.');
    await visible('Beklemede');
    await logout();

    await login(advisor, 'advisor');
    await page.goto(base + path);
    await submitAction('Başvuruyu onayla', 'Başvuru onaylandı.');
    await button('İlerlemeyi güncelle').click();
    await checkLayout(page, 'project-progress', screenshots);
    await page.getByLabel('İlerleme yüzdesi').fill('100');
    await dialog().getByRole('button', { name: 'İlerlemeyi güncelle', exact: true }).click();
    await visible('İlerlemeyi %100 yapmak için “Projeyi tamamla” işlemini kullanın.');
    await page.getByLabel('İlerleme yüzdesi').fill('62');
    await dialog().getByRole('button', { name: 'İlerlemeyi güncelle', exact: true }).click();
    await visible('%62');
    await submitAction('Projeyi tamamla', 'Proje tamamlandı.');
    await visible('%100');
    await link('Öğrenciler').click();
    await page.getByRole('list', { name: 'Öğrenci listesi' }).getByText(student.name).waitFor();
    await checkLayout(page, 'project-students', screenshots);

    await logout();
    await login(student, 'student');
    const editPath = `/projects/${fixtures[1].id}`;
    await page.goto(`${base}${editPath}/edit`);
    await page.getByLabel('Danışman', { exact: true }).selectOption({ label: secondAdvisor.name });
    const draftDescription = 'Durum değişirken yazılan taslak.';
    await page.getByLabel('Açıklama').fill(draftDescription);
    const rejection = 'Güncel danışman kararı.';
    await json(await advisorApi.patch(`/api${editPath}/tracking`, {
      data: { action: 'reject', expectedRevision: fixtures[1].revision, decisionNote: rejection },
    }));
    await button('Değişiklikleri kaydet').click();
    await visible('Projenin durumu değişti. Taslağınız korundu.');
    await visible(rejection);
    await visible(`Taslakta seçilen danışman: ${secondAdvisor.name}.`);
    assert.equal(await page.getByLabel('Açıklama').inputValue(), draftDescription);
    assert.equal(await page.getByLabel('Danışman', { exact: true }).count(), 0);
    const safeEdit = page.waitForRequest((candidate) => candidate.method() === 'PATCH' && candidate.url().endsWith(editPath));
    await button('Değişiklikleri kaydet').click();
    assert.deepEqual((await safeEdit).postDataJSON(), { description: draftDescription });
    await visible('Proje güncellendi.');
    const stillRejected = await json(await studentApi.get(`/api${editPath}`));
    assert.equal(stillRejected.status, 'rejected');
    assert.equal(stillRejected.advisorId, advisorId);

    const lockedPath = `/projects/${fixtures[3].id}`;
    await page.goto(`${base}${lockedPath}/edit`);
    await page.getByLabel('Açıklama').fill('Kopyalanabilir taslak');
    await json(await advisorApi.patch(`/api${lockedPath}/tracking`, {
      data: { action: 'approve', expectedRevision: fixtures[3].revision },
    }));
    await button('Değişiklikleri kaydet').click();
    await visible('Bu proje düzenlemeye açık değil. Taslak metnini buradan kopyalayabilirsiniz.');
    assert.equal(await page.getByLabel('Açıklama').inputValue(), 'Kopyalanabilir taslak');
    assert(await page.getByLabel('Açıklama').evaluate((element) => element.readOnly));
    assert.equal(await button('Değişiklikleri kaydet').count(), 0);
    await checkLayout(page, 'project-edit-conflict', screenshots);
    console.log('Browser: lost creation response, safe retry after reload, partial edits, state conflicts, and list keyboard focus passed.');
    console.log('Browser: student and advisor project flows, filters, pagination, dialogs, role access and stale revision refresh passed.');
  } finally {
    await studentApi.dispose();
    await advisorApi.dispose();
    await page.close();
  }
}
