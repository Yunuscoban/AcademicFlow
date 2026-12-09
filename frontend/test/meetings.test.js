import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadMeetingWeek, scanPages } from '../src/api/meetings.js';
import { meetingSubmission } from '../src/workspace/meeting-submission.js';
import {
  hasVisibleConflict, istanbulDateTime, istanbulDay, meetingActions, meetingFilters, meetingQuery, monday, readMeetingDraft, restoredFields,
} from '../src/workspace/meetings.js';

const startsAt = '2026-12-10T09:00+03:00';
const endsAt = '2026-12-10T10:00+03:00';
const body = { startsAt, endsAt, requestNote: 'Kaynakları gözden geçirelim.' };

function storageFixture() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
}

test('Istanbul date conversion supplies the right offset and rejects calendar overflow, gaps and folds', () => {
  assert.equal(istanbulDateTime('2026-12-10T09:00'), startsAt);
  assert.equal(istanbulDateTime('2015-01-05T09:00'), '2015-01-05T09:00+02:00');
  assert.equal(istanbulDateTime('2015-03-29T03:30'), null);
  assert.equal(istanbulDateTime('2026-02-29T09:00'), null);
  assert.equal(istanbulDateTime('2026-12-10T24:00'), null);
  assert.equal(istanbulDateTime('2015-11-08T03:30'), null);
  assert.equal(istanbulDay('2026-12-13T21:15:00Z'), '2026-12-14');
  assert.equal(monday(istanbulDay('2026-12-13T21:15:00Z')), '2026-12-14');
});

test('meeting draft normalizes notes, excludes extra fields and rejects reversed intervals', () => {
  const fields = { projectId: '2', startsAt: startsAt.slice(0, 16), endsAt: endsAt.slice(0, 16), requestNote: ' ' + body.requestNote + '\n' };
  assert.deepEqual(readMeetingDraft(fields), { errors: {}, body });
  assert.ok(readMeetingDraft({ ...fields, endsAt: fields.startsAt }).errors.endsAt);
  assert.ok(readMeetingDraft({ ...fields, requestNote: '\u200b' }).errors.requestNote);
});

test('unsupported historical offsets and out-of-range dates produce field errors', () => {
  assert.equal(istanbulDateTime('1880-01-01T10:30'), null);
  assert.equal(istanbulDateTime('1000-01-01T00:00'), null);
  assert.equal(istanbulDateTime('10000-01-01T10:30'), null);
  assert.equal(istanbulDateTime('2026-12-10T09:00\n'), null);
  const { errors } = readMeetingDraft({ projectId: '2', startsAt: '1880-01-01T10:30', endsAt: '10000-01-01T10:30', requestNote: '' });
  assert.deepEqual(Object.keys(errors), ['startsAt', 'endsAt']);
});

test('filter URLs normalize identifiers and retain only supported values', () => {
  const filters = meetingFilters(new URLSearchParams('projectId=004&status=approved&page=3&view=list&week=2026-12-10'));
  assert.deepEqual(filters, { projectId: '4', status: 'approved', page: 3, view: 'list', week: '2026-12-07' });
  assert.equal(meetingQuery({ ...filters, week: undefined, view: undefined }), '?projectId=4&status=approved&page=3');
  assert.equal(meetingFilters(new URLSearchParams('projectId=-1&status=constructor&page=bad')).status, '');
});

test('weekly calendar walks enough pages, puts Istanbul week-boundary records on the correct week and orders by time then id', async () => {
  const records = Array.from({ length: 55 }, (_, index) => ({ id: 70 - index, startsAt: '2026-12-13T21:00:00.000Z' }));
  const newer = { id: 71, startsAt: '2026-12-20T21:00:00.000Z' };
  const older = { id: 1, startsAt: '2026-12-13T20:59:59.999Z' };
  const data = [newer, ...records, older, ...Array(50).fill(older)];
  const calls = [];
  const result = await loadMeetingWeek('2026-12-14', undefined, async ({ page, pageSize }) => {
    calls.push(page);
    return { data: data.slice((page - 1) * pageSize, page * pageSize), meta: { total: data.length } };
  });
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(result.map(({ id }) => id), records.toReversed().map(({ id }) => id));
});

test('calendar scan stops when aborted even if the server resolves the old request', async () => {
  const controller = new AbortController();
  let visited = false;
  await assert.rejects(scanPages(async () => {
    controller.abort();
    return { data: [{ id: 1 }], meta: { total: 100 } };
  }, () => { visited = true; }, controller.signal), { name: 'AbortError' });
  assert.equal(visited, false);
});

test('action affordances use start and end boundaries and final states', () => {
  const meeting = { status: 'approved', startsAt, endsAt };
  assert.deepEqual(meetingActions('student', meeting, Date.parse(startsAt) - 1), ['cancel']);
  assert.deepEqual(meetingActions('student', meeting, Date.parse(startsAt)), []);
  assert.deepEqual(meetingActions('advisor', meeting, Date.parse(endsAt)), ['cancel']);
  assert.deepEqual(meetingActions('advisor', meeting, Date.parse(endsAt) + 1), ['complete', 'cancel']);
  assert.deepEqual(meetingActions('advisor', { ...meeting, status: 'pending' }, Date.parse(startsAt)), ['reject']);
  assert.deepEqual(meetingActions('advisor', { ...meeting, status: 'rejected' }), []);
});

test('visible conflict uses half-open intervals across projects', () => {
  const pending = { projectId: 1, status: 'pending', startsAt: '2026-12-10T06:00:00.000Z', endsAt: '2026-12-10T07:00:00.000Z' };
  const next = { projectId: 2, status: 'approved', startsAt: pending.endsAt, endsAt: '2026-12-10T08:00:00.000Z' };
  assert.equal(hasVisibleConflict(pending, [next]), false);
  assert.equal(hasVisibleConflict(pending, [{ ...next, startsAt: '2026-12-10T06:59:59.999Z' }]), true);
});

test('saved request survives reload with its original key and data and prevents mutation or cross-user replay', () => {
  const storage = storageFixture();
  const original = meetingSubmission(2, () => storage).prepare(4, body);
  assert.match(original.key, /^[0-9a-f]{32}$/);
  const reloaded = meetingSubmission(2, () => storage);
  assert.deepEqual(reloaded.read(), original);
  assert.deepEqual(restoredFields(reloaded.read()), { projectId: '4', startsAt: startsAt.slice(0, 16), endsAt: endsAt.slice(0, 16), requestNote: body.requestNote });
  assert.deepEqual(reloaded.prepare(4, body), original);
  assert.equal(reloaded.prepare(4, { ...body, requestNote: 'Different' }), null);
  assert.equal(reloaded.prepare(5, body), null);
  assert.equal(meetingSubmission(3, () => storage).read(), null);
  assert.equal(reloaded.clear(original.key), true);
  assert.notEqual(reloaded.prepare(4, body).key, original.key);
});

test('no key is offered when sessionStorage is denied, full or fails verified readback', () => {
  const denied = () => { throw new DOMException('Blocked', 'SecurityError'); };
  const full = () => ({ getItem: () => null, setItem: () => { throw new DOMException('Quota', 'QuotaExceededError'); } });
  const dropped = () => ({ getItem: () => null, setItem: () => {} });
  for (const getStorage of [denied, full, dropped]) assert.equal(meetingSubmission(1, getStorage).prepare(4, body), null);
});

test('the recovered key is retained if storage disappears and is never replaced by another stored key', () => {
  const storage = storageFixture();
  let available = true;
  const submission = meetingSubmission(2, () => {
    if (!available) throw new DOMException('Denied', 'SecurityError');
    return storage;
  });
  const saved = submission.prepare(4, body);
  available = false;
  assert.equal(submission.read(), null);
  assert.equal(submission.prepare(4, body, saved.key), null);
  available = true;
  assert.deepEqual(submission.read(), saved);
  assert.equal(submission.clear(saved.key), true);
  assert.deepEqual(submission.prepare(4, body, saved.key), saved);
  assert.equal(submission.clear(saved.key), true);
  const next = submission.prepare(4, body);
  assert.notEqual(next.key, saved.key);
  assert.equal(submission.prepare(4, body, saved.key), null);
});
