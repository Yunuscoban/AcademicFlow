import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'playwright-core';
import { istanbulDay, shiftDay } from '../src/workspace/meetings.js';

export async function runMeetingScenarios(context, base, student, advisor, screenshots, checkLayout, seedPastMeeting) {
  const page = await context.newPage();
  const studentApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const advisorApi = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const dialog = page.getByRole('dialog');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const command = (name) => dialog.getByRole('button', { name, exact: true });
  const shown = (text) => page.getByText(text, { exact: true }).waitFor();
  const slotDay = shiftDay(istanbulDay(), 4);
  const laterDay = shiftDay(slotDay, 14);
  const firstTitle = 'Kıyı araştırması · saha görüşmeleri';
  const secondTitle = 'Sözlü tarih · çalışma oturumları';
  const note = 'Gözlem çizelgesini ve kaynak listesini birlikte değerlendirelim.';
  const approval = 'Görüşmeyi onayla';
  const confirmation = 'İşlemi onayla';
  const approve = { action: 'approve' };
  const entry = (title, time) => page.locator('.agenda-entry-button').filter({ hasText: title }).filter({ hasText: time });
  const agendaTitle = page.locator('#agenda-title');

  async function data(response, status = 200) {
    assert.equal(response.status(), status, new URL(response.url()).pathname);
    return (await response.json()).data;
  }

  async function login(user, role) {
    await page.goto(`${base}/login`);
    await page.locator('input[name="email"]').fill(user.email);
    await page.locator('input[name="password"]').fill(user.password);
    await button('Giriş yap').click();
    await page.waitForURL(`**/dashboard/${role}`);
  }

  async function project(title, advisorId) {
    const project = await data(await studentApi.post('/api/projects', {
      data: { title, description: 'Görüşme akışları için izole araştırma projesi.', advisorId, type: 'thesis' },
    }), 201);
    await data(await advisorApi.patch(`/api/projects/${project.id}/tracking`, { data: { ...approve, expectedRevision: project.revision } }));
    return project.id;
  }

  async function meeting(projectId, day, start, end, requestNote) {
    return data(await studentApi.post(`/api/projects/${projectId}/meetings`, {
      headers: { 'Idempotency-Key': randomBytes(16).toString('hex') },
      data: { startsAt: `${day}T${start}+03:00`, endsAt: `${day}T${end}+03:00`, requestNote },
    }), 201);
  }

  async function openAction(title, time, action) {
    await entry(title, time).click();
    await command(action).click();
    await dialog.getByRole('heading', { name: action, exact: true }).waitFor();
  }

  async function checkDelayed409({ meetingId, code, message, afterClose, afterRefresh, submit }) {
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.route((url) => url.pathname === '/api/meetings' &&
      !(url.searchParams.get('pageSize') === '50' && url.searchParams.has('projectId')), async (route) => {
      started.resolve();
      await release.promise;
      await route.continue().catch(() => {});
    }, { times: 1 });

    try {
      await submit();
      const response = page.waitForResponse((item) =>
        item.url().endsWith(`/api/meetings/${meetingId}/status`) && item.request().method() === 'PATCH');
      await command(confirmation).focus();
      await page.keyboard.press('Enter');
      const result = await response;
      assert.equal(result.status(), 409);
      assert.equal((await result.json()).error.code, code);
      await dialog.getByRole('alert').filter({ hasText: message }).waitFor();
      await started.promise;
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert(await agendaTitle.evaluate((node) => node === document.activeElement));
      await afterClose?.();
    } finally {
      release.resolve();
    }
    await afterRefresh();
  }

  async function logout() {
    await button('Çıkış yap').click();
    await page.waitForURL('**/login');
  }

  try {
    await data(await studentApi.post('/api/auth/login', { data: { email: student.email, password: student.password } }));
    const advisorUser = await data(await advisorApi.post('/api/auth/login', { data: { email: advisor.email, password: advisor.password } }));
    const first = await project(firstTitle, advisorUser.id);
    const second = await project(secondTitle, advisorUser.id);
    await page.goto(`${base}/dashboard/student`);
    await page.getByRole('heading', { name: `Merhaba, ${student.name}`, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), 'America/New_York');
    await page.goto(`${base}/projects/${first}`);
    await page.getByRole('link', { name: /Görüşme talep et/ }).click();
    const projectField = page.getByLabel('Proje', { exact: true });
    const submit = button('Talebi gönder');
    const requestUrl = `**/api/projects/${first}/meetings`;
    const posted = [];
    page.on('request', (candidate) => {
      if (candidate.method() === 'POST' && candidate.url().endsWith(`/projects/${first}/meetings`)) posted.push(candidate);
    });
    await page.getByLabel('Proje', { exact: true }).getByRole('option', { name: firstTitle }).waitFor({ state: 'attached' });
    assert.equal(await projectField.inputValue(), String(first));

    async function fill(day) {
      await page.getByLabel('Başlangıç', { exact: true }).fill(day + 'T10:30');
      await page.getByLabel('Bitiş', { exact: true }).fill(day + 'T11:00');
      await page.getByLabel('Görüşme notu (isteğe bağlı)').fill(note);
    }
    await submit.click();
    await shown('Geçerli bir başlangıç tarihi ve saati girin.');
    assert(await page.getByLabel('Başlangıç', { exact: true }).evaluate((node) => node === document.activeElement));
    await fill('1880-01-01');
    await submit.click();
    await shown('Geçerli bir başlangıç tarihi ve saati girin.');
    await shown('Geçerli bir bitiş tarihi ve saati girin.');
    assert.equal(posted.length, 0);
    await fill(shiftDay(slotDay, -10));
    await submit.click();
    await shown('Başlangıç saati geçti. İleri bir tarih ve saat seçin.');
    assert.equal(await page.getByLabel('Başlangıç', { exact: true }).getAttribute('aria-invalid'), 'true');
    assert.equal(await page.getByLabel('Görüşme notu (isteğe bağlı)').inputValue(), note);
    assert.equal(posted.length, 1);
    await fill(slotDay);
    await checkLayout(page, 'meeting-request', screenshots);

    const storageMessage = 'Tarayıcı depolaması kullanılamıyor. Talep gönderilmedi, taslağınız korundu.';
    await page.evaluate(() => {
      const storage = sessionStorage;
      let index = 0;
      for (const length of [1048576, 65536, 2048, 32]) {
        for (;;) {
          try { storage.setItem('meeting-quota-' + index, 'x'.repeat(length)); index++; } catch (error) {
            if (error.name !== 'QuotaExceededError') throw error;
            break;
          }
        }
      }
    });
    await submit.click();
    await shown(storageMessage);
    assert.equal(posted.length, 1);
    assert.equal(await page.getByLabel('Görüşme notu (isteğe bağlı)').inputValue(), note);
    const ownStorage = await page.evaluateHandle(() => {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith('meeting-quota-')) sessionStorage.removeItem(key);
      const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
      Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('Blocked', 'SecurityError'); } });
      return original;
    });
    await submit.click();
    await shown(storageMessage);
    assert.equal(posted.length, 1);
    await ownStorage.evaluate((original) => {
      if (original) Object.defineProperty(window, 'sessionStorage', original);
      else delete window.sessionStorage;
    });

    const release = Promise.withResolvers();
    const intercepted = Promise.withResolvers();
    let createdId;
    await page.route(requestUrl, async (route) => {
      try {
        const saved = await data(await route.fetch(), 201);
        createdId = saved.id;
        intercepted.resolve();
        await release.promise;
      } catch (error) {
        intercepted.reject(error);
      } finally {
        await route.abort('failed');
      }
    }, { times: 1 });
    try {
      await submit.evaluate((element) => { element.click(); element.click(); });
      await intercepted.promise;
      assert.equal(posted.length, 2);
      assert.equal(posted.at(-1).postDataJSON().startsAt, slotDay + 'T10:30+03:00');
    } finally {
      release.resolve();
    }
    await shown('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
    await page.reload();
    assert.equal(await page.getByLabel('Görüşme notu (isteğe bağlı)').inputValue(), note);
    await page.addInitScript(() => {
      if (window.name !== 'block-meeting-storage-on-open') return;
      const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true, get() { throw new DOMException('Blocked', 'SecurityError'); },
      });
      window.addEventListener('restore-meeting-test-storage', () => {
        if (original) Object.defineProperty(window, 'sessionStorage', original);
        else delete window.sessionStorage;
        window.name = '';
      }, { once: true });
    });
    await page.evaluate(() => { window.name = 'block-meeting-storage-on-open'; });
    await page.reload();
    await projectField.getByRole('option', { name: firstTitle }).waitFor({ state: 'attached' });
    const draftDay = shiftDay(slotDay, 1);
    const newDraft = 'Yeni görüşme için ayrı taslak.';
    await fill(draftDay);
    await page.getByLabel('Görüşme notu (isteğe bağlı)').fill(newDraft);
    await submit.click();
    await shown(storageMessage);
    assert.equal(posted.length, 2);
    await page.evaluate(() => window.dispatchEvent(new Event('restore-meeting-test-storage')));
    await submit.click();
    await page.getByText('Önceki talep kurtarıldı.', { exact: false }).waitFor();
    assert.equal(posted.length, 2);
    assert.equal(await page.getByLabel('Görüşme notu (isteğe bağlı)').inputValue(), note);
    await button('Aynı talebi tekrar gönder').click();
    await shown('Önceki görüşme talebi doğrulandı. Taslağınız korundu.');
    assert.equal(await page.getByLabel('Görüşme notu (isteğe bağlı)').inputValue(), newDraft);
    assert.equal(await page.getByLabel('Başlangıç', { exact: true }).inputValue(), draftDay + 'T10:30');
    assert.equal(posted.length, 3);
    assert.equal(posted[1].headers()['idempotency-key'], posted[2].headers()['idempotency-key']);
    assert.deepEqual(posted[1].postDataJSON(), posted[2].postDataJSON());
    const allFirst = await data(await studentApi.get(`/api/meetings?projectId=${first}`));
    assert.deepEqual(allFirst.map(({ id }) => id), [createdId]);

    const overlapping = await meeting(second, slotDay, '10:45', '11:15', 'Alan notlarını karşılaştırma');
    const stale = await meeting(second, slotDay, '11:30', '11:55', 'İptal edilecek taslak');
    const advisorCancel = await meeting(first, slotDay, '13:00', '13:30', 'Takvim değişikliği');
    await data(await advisorApi.patch(`/api/meetings/${advisorCancel.id}/status`, { data: approve }));
    await meeting(first, slotDay, '15:00', '15:30', 'Öğrenci iptal örneği');
    await page.goto(`${base}/meetings?week=${slotDay}`);
    const studentEntry = entry(firstTitle, '15:00');
    await studentEntry.focus();
    await page.keyboard.press('Enter');
    assert(await dialog.getByRole('heading', { name: firstTitle, exact: true }).evaluate((node) => node === document.activeElement));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.textContent.includes('15:00'));
    await openAction(firstTitle, '15:00', 'Görüşmeyi iptal et');
    await command(confirmation).click();
    await shown('Görüşme iptal edildi.');
    await logout();

    await login(advisor, 'advisor');
    await page.getByRole('heading', { name: 'Görüşme ajandası' }).waitFor();
    await page.getByRole('link', { name: '3 incelenecek görüşme talebi' }).waitFor();
    await page.goto(`${base}/projects/${first}`);
    await button('Projeyi tamamla').click();
    await command('Projeyi tamamla').click();
    await dialog.getByRole('alert').filter({ hasText: 'bekleyen veya onaylanmış görüşmeleri sonuçlandırın' }).waitFor();
    assert(await dialog.evaluate((node) => node.contains(document.activeElement)));
    await dialog.getByRole('link', { name: 'Görüşmeleri aç' }).press('Enter');
    await page.waitForURL((url) => url.pathname === '/meetings' && url.searchParams.get('projectId') === String(first) && url.searchParams.get('view') === 'list');
    await entry(firstTitle, '10:30').getByText('Onay bekliyor').waitFor();
    await page.goto(`${base}/meetings?week=${slotDay}`);
    await entry(firstTitle, '10:30').waitFor();
    await openAction(firstTitle, '10:30', approval);
    await page.route(`**/api/meetings/${createdId}/status`, async (route) => {
      await data(await route.fetch());
      await route.abort('failed');
    }, { times: 1 });
    await command(confirmation).click();
    await dialog.getByRole('alert').filter({ hasText: 'Sunucudaki güncel durum: Onaylandı.' }).waitFor();
    assert.equal(await command(confirmation).count(), 0, 'Confirmed by a refreshed record after a lost PATCH response');
    await command('Kapat').click();
    await entry(secondTitle, '10:45').getByText('Takvim çakışması').waitFor();
    await checkLayout(page, 'meeting-agenda', screenshots);

    await openAction(secondTitle, '10:45', approval);
    const conflictResponse = page.waitForResponse((response) =>
      response.url().endsWith(`/api/meetings/${overlapping.id}/status`) && response.request().method() === 'PATCH');
    await command(confirmation).focus();
    await page.keyboard.press('Enter');
    const conflict = await conflictResponse;
    assert.equal(conflict.status(), 409);
    assert.equal((await conflict.json()).error.code, 'MEETING_TIME_CONFLICT');
    await dialog.getByRole('alert').filter({ hasText: 'birinin onaylı görüşmesiyle çakışıyor' }).waitFor();
    assert(await command(confirmation).evaluate((node) => node === document.activeElement && !node.disabled));
    await page.keyboard.press('Shift+Tab');
    assert(await command('Ayrıntılara dön').evaluate((node) => node === document.activeElement));
    await entry(secondTitle, '10:45').getByText('Onay bekliyor').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction((id) => document.activeElement?.dataset.meetingId === String(id), overlapping.id);
    for (const moveFocus of [false, true]) {
      const statusFilter = page.getByLabel('Durum', { exact: true });
      await checkDelayed409({
        meetingId: overlapping.id, code: 'MEETING_TIME_CONFLICT', message: 'birinin onaylı görüşmesiyle çakışıyor',
        submit: () => openAction(secondTitle, '10:45', approval),
        afterClose: moveFocus ? () => statusFilter.focus() : undefined,
        afterRefresh: async () => {
          await entry(secondTitle, '10:45').getByText('Onay bekliyor').waitFor();
          if (moveFocus) assert(await statusFilter.evaluate((node) => node === document.activeElement));
          else await page.waitForFunction((id) => document.activeElement?.dataset.meetingId === String(id), overlapping.id);
        },
      });
    }
    await entry(secondTitle, '10:45').focus();
    await page.keyboard.press('Enter');
    await command('Talebi reddet').click();
    await command(confirmation).click();
    await shown('Ret gerekçesi alanını doldurun.');
    await dialog.getByLabel('Ret gerekçesi').fill('Onaylanmış bir saha görüşmesiyle çakışıyor.');
    await checkLayout(page, 'meeting-decision', screenshots);
    await command(confirmation).click();
    await shown('Talep reddedildi.');
    assert.equal((await data(await advisorApi.get(`/api/meetings?projectId=${second}&status=rejected`)))[0].id, overlapping.id);

    await openAction(secondTitle, '11:30', approval);
    await data(await studentApi.patch(`/api/meetings/${stale.id}/status`, { data: { action: 'cancel' } }));
    const staleResponse = page.waitForResponse((response) =>
      response.url().endsWith(`/api/meetings/${stale.id}/status`) && response.request().method() === 'PATCH');
    await command(confirmation).focus();
    await page.keyboard.press('Enter');
    const invalidState = await staleResponse;
    assert.equal(invalidState.status(), 409);
    assert.equal((await invalidState.json()).error.code, 'INVALID_MEETING_STATE');
    await dialog.getByRole('alert').filter({ hasText: 'Sunucudaki güncel durum: İptal edildi.' }).waitFor();
    assert.equal(await command(confirmation).count(), 0, 'A stale command must be removed after a 409');
    assert(await dialog.getByRole('heading', { name: secondTitle, exact: true }).evaluate((node) => node === document.activeElement));
    await page.keyboard.press('Tab');
    assert(await command('Ayrıntılara dön').evaluate((node) => node === document.activeElement));
    await entry(secondTitle, '11:30').getByText('İptal edildi').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction((id) => document.activeElement?.dataset.meetingId === String(id), stale.id);

    for (const staysVisible of [true, false]) {
      const later = await meeting(second, slotDay, '12:00', '12:30', 'Yenileme sırasında iptal edilen görüşme');
      await page.goto(`${base}/meetings?week=${slotDay}${staysVisible ? '' : '&view=list&status=pending'}`);
      await page.locator(`[data-meeting-id="${later.id}"]`).waitFor();
      await checkDelayed409({
        meetingId: later.id, code: 'INVALID_MEETING_STATE', message: 'Sunucudaki güncel durum: İptal edildi.',
        submit: async () => {
          await page.locator(`[data-meeting-id="${later.id}"]`).click();
          await command(approval).click();
          await data(await studentApi.patch(`/api/meetings/${later.id}/status`, { data: { action: 'cancel' } }));
        },
        afterRefresh: async () => {
          if (staysVisible) await page.waitForFunction((id) => document.activeElement?.dataset.meetingId === String(id), later.id);
          else {
            await shown('Eşleşen görüşme bulunamadı');
            assert(await agendaTitle.evaluate((node) => node === document.activeElement));
          }
        },
      });
    }
    await page.goto(`${base}/meetings?week=${slotDay}`);

    await openAction(firstTitle, '13:00', 'Görüşmeyi iptal et');
    await dialog.getByLabel('İptal gerekçesi').fill('Saha ziyareti ertelendi.');
    await command(confirmation).click();
    await shown('Görüşme iptal edildi.');

    const past = new Date(Math.floor((Date.now() - 7200000) / 1000) * 1000);
    const endedAt = past.getTime() + 1800000;
    await seedPastMeeting(first, past, new Date(endedAt));
    await page.clock.install({ time: new Date(endedAt - 10000) });
    await page.clock.pauseAt(new Date(endedAt - 1000));
    await page.goto(`${base}/meetings?projectId=${first}&status=approved&view=list`);
    const boundaryEntry = page.locator('.agenda-entry-button').filter({ has: page.locator(`time[datetime="${past.toISOString()}"]`) });
    await boundaryEntry.waitFor();
    await checkLayout(page, 'meeting-history', screenshots);
    await page.clock.setSystemTime(new Date(endedAt - 1000));
    await boundaryEntry.evaluate((node) => node.click());
    await command('Görüşmeyi iptal et').waitFor();
    assert.equal(await page.evaluate(() => Date.now()), endedAt - 1000, 'Browser clock must be paused before the meeting ends');
    assert.equal(await command('Görüşmeyi tamamla').count(), 0, 'Completion is hidden before the end');
    await page.clock.runFor(1000);
    assert.equal(await command('Görüşmeyi tamamla').count(), 0, 'Completion is hidden at the exact end');
    await page.clock.runFor(1);
    await command('Görüşmeyi tamamla').waitFor();
    await page.clock.setSystemTime(new Date());
    await page.clock.resume();
    await command('Görüşmeyi tamamla').click();
    await dialog.getByLabel('Görüşme sonucu').fill('Saha çizelgesi güncellendi, yeni kayıtlar hazır.');
    await command(confirmation).click();
    await shown('Görüşme sonucu kaydedildi.');
    await page.getByLabel('Durum', { exact: true }).selectOption('completed');
    await page.locator('.agenda-entry-button').filter({ hasText: firstTitle }).click();
    await shown('Saha çizelgesi güncellendi, yeni kayıtlar hazır.');
    await command('Kapat').click();

    await page.getByLabel('Proje', { exact: true }).selectOption(String(second));
    await shown('Eşleşen görüşme bulunamadı');
    await page.getByLabel('Durum', { exact: true }).selectOption('rejected');
    await page.locator('.agenda-entry-button').filter({ hasText: secondTitle }).click();
    await shown('Onaylanmış bir saha görüşmesiyle çakışıyor.');
    await command('Kapat').click();
    const delayed = Promise.withResolvers();
    const releaseList = Promise.withResolvers();
    await page.route((url) => url.pathname === '/api/meetings' && url.searchParams.get('status') === 'approved', async (route) => {
      delayed.resolve();
      await releaseList.promise;
      await route.continue().catch(() => {});
    }, { times: 1 });
    await page.getByLabel('Durum', { exact: true }).selectOption('approved');
    await delayed.promise;
    await page.getByLabel('Durum', { exact: true }).selectOption('rejected');
    releaseList.resolve();
    await page.locator('.agenda-entry-button').filter({ hasText: secondTitle }).waitFor();
    assert.equal(await page.getByLabel('Durum', { exact: true }).inputValue(), 'rejected');

    for (let minute = 0; minute < 51; minute++) {
      const pad = (value) => String(value).padStart(2, '0');
      await meeting(second, laterDay, `09:${pad(minute)}`, `09:${pad(minute + 1)}`, 'Ajanda sayfalama denemesi');
    }
    await page.goto(`${base}/meetings?projectId=${second}&status=pending&week=${laterDay}`);
    await page.waitForFunction(() => document.querySelectorAll('.agenda-entry-button').length === 51);
    await entry(secondTitle, '09:00').waitFor();
    await checkLayout(page, 'meeting-dense', screenshots);
    await button('Tüm kayıtlar').click();
    await shown('Sayfa 1 / 6');
    assert.equal(await page.locator('.agenda-entry-button').count(), 10);
    await button('Sonraki').click();
    await shown('Sayfa 2 / 6');
    assert(await page.getByRole('heading', { name: 'Görüşme kayıtları' }).evaluate((node) => node === document.activeElement));
    console.log('Browser: meeting lifecycle, browser timezone, lost responses, persisted replay, denied and full storage, conflicts, 51 calendar entries, server pagination and keyboard focus passed.');
  } finally {
    await page.close();
    await studentApi.dispose();
    await advisorApi.dispose();
  }
}
