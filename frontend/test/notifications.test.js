import assert from 'node:assert/strict';
import test from 'node:test';
import { createNotificationsApi } from '../src/api/notifications.js';
import { createNotificationStore } from '../src/workspace/notification-store.js';
import { notificationBadge, notificationDate, notificationListPath, notificationPage, notificationPresentation, notificationPreview, notificationQuery, unreadNotificationPath } from '../src/workspace/notifications.js';

test('presents every supported notification and builds only known targets', () => {
  const types = ['project_submitted', 'project_resubmitted', 'project_assigned', 'project_approved', 'project_rejected',
    'project_progress_changed', 'project_completed', 'meeting_requested', 'meeting_approved', 'meeting_rejected',
    'meeting_cancelled', 'meeting_completed', 'feedback_created'];
  const labels = types.map((type) => {
    const kind = type.split('_')[0];
    const target = { kind, projectId: 7, meetingId: 9, feedbackId: 8, projectTitle: '<uzun başlık>' };
    const result = notificationPresentation({ type, target });
    assert.equal(result.icon, kind);
    assert.equal(result.href, { project: '/projects/7', meeting: '/meetings?projectId=7&view=list', feedback: '/projects/7/feedback' }[kind]);
    assert.equal(result.projectTitle, target.projectTitle);
    return result.title;
  });
  assert.equal(new Set(labels).size, 13);
  assert.equal(notificationPresentation({ type: 'unavailable', target: null }).href, null);
  assert.equal(notificationPresentation({ type: 'meeting_completed', target: { kind: 'meeting', projectId: 7 } }).href, null);
  assert.equal(notificationPresentation({ type: 'project_approved', target: { kind: 'project', projectId: 'https://example.test' } }).href, null);
});

test('bounds pages, preserves known filters, caps the badge and formats in Istanbul', () => {
  assert.deepEqual(notificationPage(new URLSearchParams('status=unread&page=3')), { status: 'unread', page: 3 });
  assert.deepEqual(notificationPage(new URLSearchParams('status=other&page=4294967296')), { status: 'all', page: 1 });
  assert.equal(notificationListPath(notificationQuery({ status: 'read', page: 2 })), '/notifications?status=read&page=2');
  assert.equal(notificationListPath(notificationQuery()), '/notifications');
  assert.equal(notificationBadge(0), null);
  assert.equal(notificationBadge(111), '99+');
  assert.match(notificationDate('2026-12-13T22:15:00Z'), /14 Ara 2026.*01:15/);
});

test('binds every API call to the expected viewer and uses bodyless writes', async (t) => {
  const fixture = t.mock.method(globalThis, 'fetch', async (path) => {
    if (path.endsWith('/4/read')) return new Response(null, { status: 204 });
    if (path.endsWith('/read-all')) return Response.json({ data: { updated: 1 } });
    if (path.endsWith('/unread-count')) return Response.json({ data: { count: 1 } });
    return Response.json({ data: [], meta: { page: 1, pageSize: 10, total: 0, unreadTotal: 0 } });
  });
  const api = createNotificationsApi({ id: 9, role: 'advisor' });
  await api.read(unreadNotificationPath);
  await api.read('/notifications');
  await api.markRead(4);
  await api.markRead();
  assert.deepEqual(fixture.mock.calls.map(({ arguments: [path, options] }) => [path, options.method]), [
    ['/api/notifications/unread-count', 'GET'], ['/api/notifications', 'GET'],
    ['/api/notifications/4/read', 'PATCH'], ['/api/notifications/read-all', 'PATCH'],
  ]);
  for (const { arguments: [, options] } of fixture.mock.calls) {
    assert.equal(options.headers['X-AcademicFlow-Viewer'], 'advisor:9');
    assert.equal(options.body, undefined);
  }
});

const tick = () => new Promise((done) => setImmediate(done));
const listener = () => {};
const pageData = (fromServer, unreadTotal = 0) => ({ fromServer, data: [], meta: { unreadTotal } });

test('shares in-flight reads, aborts on last unsubscribe and ignores results after suspension', async () => {
  const reads = [];
  const store = createNotificationStore({ read(path, signal) {
    const pending = Promise.withResolvers();
    reads.push({ ...pending, path, signal });
    return pending.promise;
  } }, () => assert.fail('unexpected identity verification'));
  store.activate();
  const leaveFirst = store.subscribe('/notifications', listener);
  const leaveSecond = store.subscribe('/notifications', () => {});
  store.refreshActive();
  await tick();
  assert.equal(reads.length, 1);
  leaveFirst();
  assert.equal(reads[0].signal.aborted, false);
  leaveSecond();
  await tick();
  assert.equal(reads[0].signal.aborted, true);
  const leave = store.subscribe('/notifications', listener);
  await tick();
  store.suspend();
  assert.equal(reads[1].signal.aborted, true);
  store.activate();
  await tick();
  reads[2].resolve(pageData('current identity'));
  reads[0].resolve('old route');
  reads[1].resolve('old session');
  await tick();
  assert.equal(store.snapshot('/notifications').data.fromServer, 'current identity');
  leave();
});

test('serializes writes and revalidates all subscribed data after an ambiguous response', async () => {
  const writes = [];
  const reads = [];
  const store = createNotificationStore({
    async read(path) { reads.push(path); return pageData(reads.length); },
    markRead(id) { const op = Promise.withResolvers(); writes.push({ id, ...op }); return op.promise; },
  }, () => assert.fail('unexpected identity verification'));
  store.activate();
  const leaveCount = store.subscribe(unreadNotificationPath, listener);
  const leaveList = store.subscribe('/notifications', listener);
  await tick();
  const first = store.markRead();
  await store.markRead(15);
  assert.equal(writes.length, 1);
  writes[0].reject(Object.assign(new Error(), { code: 'NETWORK_ERROR' }));
  await first;
  await tick();
  assert.deepEqual(reads, ['/notifications', '/notifications']);
  assert.equal(store.writeSnapshot().error.code, 'NETWORK_ERROR');
  assert.equal(store.snapshot('/notifications').data.fromServer, 2);
  leaveCount();
  leaveList();
});

test('invalidates account data and pending operations before re-verifying a changed cookie', async () => {
  let checks = 0;
  let changed = false;
  const store = createNotificationStore({
    async read(path) {
      if (!changed) return pageData(path);
      throw Object.assign(new Error(), { code: 'NOTIFICATION_SESSION_CHANGED' });
    },
  }, () => { checks++; });
  store.activate();
  const leaveCount = store.subscribe(unreadNotificationPath, listener);
  const leaveList = store.subscribe('/notifications', listener);
  await tick();
  changed = true;
  store.refreshActive();
  await tick();
  assert.equal(checks, 1);
  assert.equal(store.snapshot('/notifications').data, null);
  assert.equal(store.snapshot(unreadNotificationPath).data, null);
  leaveCount();
  leaveList();
});

test('publishes preview, filtered page and counter together and rejects superseded counter reads', async () => {
  const reads = [];
  const store = createNotificationStore({ read(path, signal) {
    const pending = Promise.withResolvers();
    reads.push({ ...pending, path, signal });
    return pending.promise;
  } }, () => assert.fail('unexpected verification'));
  store.activate();
  store.subscribe(unreadNotificationPath, listener);
  await tick();
  const history = '/notifications?status=read';
  store.subscribe(history, listener);
  const observations = [];
  store.subscribe(notificationPreview, () => {
    if (store.snapshot(notificationPreview).data) observations.push([
      store.snapshot(unreadNotificationPath).data.data.count,
      store.snapshot(history).data.meta.total,
      store.snapshot(notificationPreview).data.data[0].id,
    ]);
  });
  await tick();
  assert.equal(reads[0].signal.aborted, true);
  assert.equal(reads[1].path, `${history}&includePreview=1`);
  reads[1].resolve({ data: [], meta: { total: 0, unreadTotal: 3 }, preview: [{ id: 4 }] });
  reads[0].resolve({ data: { count: 99 } });
  await tick();
  assert.deepEqual(observations, [[3, 0, 4]]);
});

test('retains a confirmed write across same-owner refresh signals and reconciles exactly once', async () => {
  const writing = Promise.withResolvers();
  const calls = [];
  let writeSignal;
  const store = createNotificationStore({
    async read(path) { calls.push(path); return pageData(path, calls.length === 1 ? 3 : 1); },
    markRead(_id, signal) { writeSignal = signal; return writing.promise; },
  }, () => assert.fail('unexpected verification'));
  store.activate();
  store.subscribe('/notifications', listener);
  store.subscribe(unreadNotificationPath, listener);
  await tick();
  const pending = store.markRead();
  store.activate();
  store.activate();
  await tick();
  assert.equal(writeSignal.aborted, false);
  assert.equal(store.snapshot(unreadNotificationPath).data.data.count, 3);
  assert.equal(calls.length, 1);
  writing.resolve(3);
  await pending;
  assert.equal(store.snapshot(unreadNotificationPath).data.data.count, 1);
  assert.equal(store.writeSnapshot().message, '3 bildirim okundu olarak işaretlendi.');
  assert.deepEqual(calls, ['/notifications', '/notifications']);
});
