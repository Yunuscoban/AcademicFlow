import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workspaceApi } from '../src/api/workspace.js';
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
