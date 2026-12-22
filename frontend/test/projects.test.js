import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedbackPath, readFeedbackPage, sendFeedback } from '../src/api/feedback.js';
import { clearFeedbackDrafts, hasFeedbackDrafts, readFeedbackDraft, writeFeedbackDraft } from '../src/workspace/feedback-drafts.js';
import {
  feedbackByteLength, feedbackSubmission, formatFeedbackDate, formatFeedbackTime, validateFeedback,
} from '../src/workspace/feedback.js';
import { workspaceApi, workspaceErrorMessage } from '../src/api/workspace.js';
import { projectSubmission } from '../src/workspace/project-submission.js';
import { actionPayload, projectFilters, projectPermissions, projectQuery, validateProjectFields } from '../src/workspace/projects.js';

test('list URLs preserve filters, literal punctuation and page while bounding defaults', () => {
  const value = projectFilters(new URLSearchParams('q=%C3%96%C4%9Frenci+%25_&type=thesis&status=pending&page=2&pageSize=20&studentId=5'));
  assert.deepEqual(value, { q: 'Öğrenci %_', type: 'thesis', status: 'pending', page: 2, pageSize: 20 });
  assert.equal(projectQuery(value), '?q=%C3%96%C4%9Frenci+%25_&type=thesis&status=pending&page=2&pageSize=20');
  assert.equal(projectQuery(projectFilters(new URLSearchParams('q=%00&type=constructor&page=-1&pageSize=51'))), '');
});

test('student and advisor actions are constrained by the project state', () => {
  assert.deepEqual(projectPermissions('student', 'rejected'), {
    edit: true, assignAdvisor: false, resubmit: true, decision: false, tracking: false,
  });
  assert(projectPermissions('advisor', 'pending').decision);
  assert(projectPermissions('advisor', 'active').tracking);
  assert(!Object.values(projectPermissions('advisor', 'completed')).some(Boolean));
});

test('forms send allowed fields, normalize IDs and preserve Unicode limits', () => {
  const form = { title: '  Kıyı gözlemi ', description: '🌿'.repeat(5000), type: 'thesis', advisorId: '3', studentId: '5' };
  const creation = validateProjectFields(form, true);
  assert.deepEqual(creation.errors, {});
  assert.deepEqual(creation.data, { title: 'Kıyı gözlemi', description: form.description, type: 'thesis', advisorId: 3 });
  assert(!('advisorId' in validateProjectFields(form, false).data));
  assert(validateProjectFields({ ...form, title: '\u200B', advisorId: '0' }, true).errors.title);
  assert(validateProjectFields({ ...form, advisorId: '0' }, true).errors.advisorId);
});

test('edit validation sends only changed fields and skips unchanged legacy text and a forbidden advisor field', () => {
  const original = { title: '\u200B', description: 'Existing', type: 'thesis', advisorId: 3 };
  const draft = { ...original, advisorId: '4', description: ' New description ' };
  assert.deepEqual(validateProjectFields(draft, false, original), { errors: {}, data: { description: 'New description' } });
  assert.deepEqual(validateProjectFields({ advisorId: '4' }, true, original), { errors: {}, data: { advisorId: 4 } });
  assert.deepEqual(validateProjectFields({ ...original, description: ' Existing ' }, true, original), { errors: {}, data: {} });
});

test('an unresolved project key survives reopening the form for the same student', () => {
  const slots = new Map();
  const storage = () => ({ getItem: (slot) => slots.get(slot) ?? null, setItem: (slot, value) => slots.set(slot, value), removeItem: (slot) => slots.delete(slot) });
  const first = projectSubmission(1, storage).getKey();
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.notEqual(projectSubmission(2, storage).getKey(), first);
  const retry = projectSubmission(1, storage);
  assert.equal(retry.getKey(), first);
  assert.equal(retry.clear(), true);
  assert.notEqual(retry.getKey(), first);
});

test('returns no key on quota errors or when the written key cannot be read back', () => {
  let quotaFull = true;
  let stored = null;
  const storage = {
    getItem: () => stored,
    setItem: (_slot, value) => {
      if (quotaFull) throw new DOMException('Quota full', 'QuotaExceededError');
      stored = value;
    },
  };
  const submission = projectSubmission(1, () => storage);
  assert.equal(submission.getKey(), null);
  const ignoredWrite = projectSubmission(1, () => ({ getItem: () => null, setItem() {} }));
  assert.equal(ignoredWrite.getKey(), null);
  quotaFull = false;
  assert.match(submission.getKey(), /^[0-9a-f]{32}$/);
  assert.equal(submission.getKey(), stored);
});

test('blocks a cached key when storage is denied and recovers the same key without rewriting it', () => {
  const key = 'a'.repeat(32);
  let blocked = true;
  const storage = () => {
    if (blocked) throw new DOMException('Storage blocked', 'SecurityError');
    return { getItem: () => key, setItem: () => assert.fail('Existing key was rewritten') };
  };
  const submission = projectSubmission(1, storage);
  assert.equal(submission.getKey(), null);
  blocked = false;
  assert.equal(submission.getKey(), key);
  blocked = true;
  assert.equal(submission.getKey(), null);
  blocked = false;
  assert.equal(submission.getKey(), key);
});

test('creation sends the key header and requires a confirmed creation response', async (t) => {
  const key = '1'.repeat(32);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { id: 42 } }));
  await assert.rejects(workspaceApi.create({ title: 'Test' }, key), { code: 'UNEXPECTED_RESPONSE' });
  assert.deepEqual(fetch.mock.calls[0].arguments[1].headers, { 'Content-Type': 'application/json', 'Idempotency-Key': key });
});

test('decision payload uses the viewed revision and rejects invisible notes and fractional progress', () => {
  assert.deepEqual(actionPayload('approve', '', { revision: 6 }).data, { action: 'approve', expectedRevision: 6 });
  assert.deepEqual(actionPayload('reject', ' Güncellenmeli. 👩‍💻 ', { revision: 9 }).data, {
    action: 'reject', expectedRevision: 9, decisionNote: 'Güncellenmeli. 👩‍💻',
  });
  assert(actionPayload('reject', '\u200B\0', { revision: 9 }).error);
  assert(actionPayload('update_progress', '9.5', {}).error);
  assert(actionPayload('update_progress', '100', {}).error);
  assert.deepEqual(actionPayload('update_progress', '99', {}).data, { action: 'update_progress', progress: 99 });
});

test('completion guidance distinguishes open meetings from invalid progress and unrelated conflicts', () => {
  assert.match(actionPayload('update_progress', '100', {}).error, /Projeyi tamamla/);
  assert.match(actionPayload('update_progress', '101', {}).error, /0–99/);
  assert.match(workspaceErrorMessage({ status: 409, code: 'PROJECT_HAS_OPEN_MEETINGS' }), /görüşmeleri sonuçlandırın/);
  assert.doesNotMatch(workspaceErrorMessage({ status: 409, code: 'INVALID_PROJECT_STATE' }), /görüşme/);
});

test('empty rejection reasons require input while approval notes remain optional', () => {
  const project = { revision: 2 };
  assert.equal(actionPayload('reject', '  ', project).error, 'Ret gerekçesini yazın.');
  assert.deepEqual(actionPayload('approve', '  ', project).data, { action: 'approve', expectedRevision: 2 });
  assert.match(actionPayload('approve', 'a'.repeat(2001), project).error, /2000/);
});

test('DELETE sends no body and no content type, and preserves revision conflict codes', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_path, options) => options.method === 'DELETE'
    ? new Response(null, { status: 204 }) : Response.json({ error: { code: 'PROJECT_REVISION_CONFLICT' } }, { status: 409 }));
  await workspaceApi.remove(42);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, '/api/projects/42');
  assert.equal(options.credentials, 'same-origin');
  assert.equal(options.body, undefined);
  assert.equal(options.headers, undefined);
  await assert.rejects(workspaceApi.track(42, { action: 'approve', expectedRevision: 7 }), { code: 'PROJECT_REVISION_CONFLICT', status: 409 });
});

function memoryStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
}

const content = { body: 'İlerleme\n\u{1FAEA}, e\u0301, العربية ve 中文' };

test('counts UTF-8 bytes and accepts visible Unicode without changing newlines or spacing', () => {
  assert.equal(feedbackByteLength('aé😀'), 7);
  assert.equal(validateFeedback(content.body), '');
  assert.equal(validateFeedback('😀'.repeat(16383) + 'abc'), '');
  assert.match(validateFeedback('😀'.repeat(16384)), /65.535/);
  for (const invalid of ['', ' \n ', '\0\u200b\u0301\u2800', '\ud800']) assert.notEqual(validateFeedback(invalid), '');
});

test('formats the date and time in Istanbul through the UTC day boundary', () => {
  const createdAt = '2026-12-11T22:05:00.000Z';
  assert.equal(formatFeedbackDate(createdAt), '12 Aralık 2026');
  assert.equal(formatFeedbackTime(createdAt), '01:05');
});

test('recovers exactly the persisted payload after a reload and isolates user and project keys', () => {
  const storage = memoryStorage();
  const submission = feedbackSubmission(2, 8, () => storage);
  const record = submission.prepare(8, content);
  assert.match(record.key, /^[0-9a-f]{32}$/);
  const reopened = feedbackSubmission(2, 8, () => storage);
  assert.deepEqual(reopened.read(), record);
  assert.deepEqual(reopened.prepare(8, content, record.key), record);
  assert.equal(reopened.prepare(8, { body: content.body + ' ' }), null);
  assert.equal(feedbackSubmission(2, 9, () => storage).read(), null);
  assert.equal(feedbackSubmission(3, 8, () => storage).read(), null);
  assert.equal(reopened.clear('a'.repeat(32)), false);
  assert.equal(reopened.clear(record.key), true);
  assert.notEqual(reopened.prepare(8, content).key, record.key);
});

test('detects storage access errors, quota and unverified writes without issuing a key', () => {
  const storage = memoryStorage();
  const record = feedbackSubmission(2, 8, () => storage).prepare(8, content);
  let permitted = false;
  const submission = feedbackSubmission(2, 8, () => {
    if (!permitted) throw new DOMException('Denied', 'SecurityError');
    return storage;
  });
  assert.deepEqual(submission.inspect(), { record: null, unavailable: true });
  assert.equal(submission.prepare(8, content, record.key), null);
  permitted = true;
  assert.deepEqual(submission.inspect(), { record, unavailable: false });
  assert.deepEqual(submission.prepare(8, content, record.key), record);

  for (const setItem of [() => {}, () => { throw new DOMException('Full', 'QuotaExceededError'); }]) {
    const unavailable = feedbackSubmission(3, 9, () => ({ getItem: () => null, setItem }));
    assert.equal(unavailable.prepare(9, content), null);
  }
});

test('isolates and clears open-tab drafts by user and project', () => {
  try {
    writeFeedbackDraft(2, 8, content.body);
    writeFeedbackDraft(2, 9, 'Other project');
    writeFeedbackDraft(3, 8, 'Other advisor');
    assert.equal(readFeedbackDraft(2, 8), content.body);
    assert.equal(readFeedbackDraft(3, 9), '');
    writeFeedbackDraft(2, 8, '');
    assert.equal(readFeedbackDraft(2, 8), '');
    assert.equal(readFeedbackDraft(2, 9), 'Other project');
    assert.equal(hasFeedbackDrafts(2), true);
    clearFeedbackDrafts(2);
    assert.equal(hasFeedbackDrafts(2), false);
    assert.equal(readFeedbackDraft(3, 8), 'Other advisor');
  } finally {
    clearFeedbackDrafts(2);
    clearFeedbackDrafts(3);
  }
});

test('requires storage write and exact readback without leaving a pending request or replacing its key', () => {
  const storage = memoryStorage();
  let write = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  const submission = feedbackSubmission(2, 8, () => ({ ...storage, setItem: (...args) => write(...args) }));
  assert.equal(submission.verifyStorage(content.body), false);
  write = () => {};
  assert.equal(submission.verifyStorage(content.body), false);
  write = storage.setItem;
  assert.equal(submission.verifyStorage(content.body), true);
  assert.equal(storage.getItem('academicflow:feedback-submission:2:8:probe'), null);
  assert.equal(submission.read(), null);
  const record = submission.prepare(8, content);
  assert.equal(submission.verifyStorage('Separate draft'), true);
  write = () => {};
  assert.equal(submission.verifyStorage('Separate draft'), false);
  assert.deepEqual(submission.read(), record);
});

test('looks up a recovered record on its actual server page and preserves the server total', async () => {
  const calls = [];
  const read = (path) => {
    calls.push(path);
    const page = Number(path.split('=').at(-1));
    return { data: [{ id: 20 - page }], meta: { page, pageSize: 10, total: 22 } };
  };
  const path = feedbackPath(8);
  assert.deepEqual(await readFeedbackPage(path, { page: 1, entryId: 17 }, undefined, read),
    { data: [{ id: 17 }], meta: { page: 3, pageSize: 10, total: 22 } });
  assert.deepEqual(calls, [path + '?page=1', path + '?page=2', path + '?page=3']);
  assert.equal((await readFeedbackPage(path, { page: 2 }, undefined, read)).meta.page, 2);
});

test('cancels a page scan on route changes', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(readFeedbackPage(feedbackPath(8), { page: 1, entryId: 3 }, controller.signal, () => {
    calls++;
    controller.abort();
    return { data: [{ id: 5 }], meta: { page: 1, pageSize: 10, total: 30 } };
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('sends an exact payload and key through the workspace API', async (t) => {
  const key = 'a'.repeat(32);
  const fakeFetch = t.mock.method(globalThis, 'fetch', (path, options) => {
    assert.equal(path, '/api/projects/8/feedback');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.headers['Idempotency-Key'], key);
    assert.deepEqual(JSON.parse(options.body), content);
    return new Response(JSON.stringify({ data: { id: 1, projectId: 8, ...content } }), { status: 201 });
  });
  assert.deepEqual(await sendFeedback(8, content, key), { id: 1, projectId: 8, ...content });
  assert.equal(fakeFetch.mock.calls.length, 1);
});
