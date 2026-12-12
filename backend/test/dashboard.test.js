const request = require('supertest');
const { createApp } = require('../src/app');
const { createDashboardService } = require('../src/services/dashboard.service');
const { createSessions } = require('../src/services/session.service');

const secret = 'test-secret-for-dashboard'.repeat(2);
const user = { id: 7, role: 'student', fullName: 'Test Student', email: 'student@example.test' };
const now = () => new Date('2030-01-01T00:00:00.123Z');
const transaction = { id: 'snapshot' };
const databaseWith = (query) => ({ query, transaction: jest.fn(async (_options, read) => read(transaction)) });

function authenticated(app) {
  let cookie;
  createSessions(secret, true).start({ cookie: (name, value) => { cookie = `${name}=${value}`; } }, user.id);
  return request(app).get('/api/dashboard').set('Cookie', cookie);
}

test('requires a server-verified role and rejects scope overrides', async () => {
  const dashboard = jest.fn(async () => ({ feedback: [], viewer: { id: 99, role: 'advisor' } }));
  const findByPk = jest.fn(async () => user);
  const app = createApp({ auth: { User: { findByPk }, config: { secret } }, dashboard });
  await request(app).get('/api/dashboard').expect('Cache-Control', 'no-store').expect(401);
  await authenticated(app).query({ userId: 15, role: 'advisor' }).expect(400);
  expect(dashboard).not.toHaveBeenCalled();
  await authenticated(app).expect('Cache-Control', 'no-store').expect(200, {
    data: { feedback: [], viewer: { id: user.id, role: user.role } },
  });
  expect(dashboard).toHaveBeenLastCalledWith(user);
  findByPk.mockResolvedValueOnce({ ...user, role: 'guest' });
  await authenticated(app).expect(403);
});

test('returns available sections on a partial failure and excludes raw database errors', async () => {
  const query = jest.fn(async (sql) => {
    if (sql.includes('JOIN feedback')) throw new Error('internal SQL detail');
    return sql.includes('COUNT(*) AS total') ? [{ total: 0 }] : [];
  });
  const database = databaseWith(query);
  const view = await createDashboardService(database, { now })(user);
  expect(view).toEqual({ asOf: now().toISOString(), projects: { totals: { total: 0 }, active: [], queue: [] },
    meetings: { upcoming: [], pendingTotal: 0, pending: [] }, feedback: null });
  expect(query).toHaveBeenCalledTimes(6);
  expect(database.transaction).toHaveBeenCalledWith({ isolationLevel: 'REPEATABLE READ', readOnly: true }, expect.any(Function));
  for (const [sql, { bind, transaction: snapshot }] of query.mock.calls) {
    expect(sql).toContain('p.student_id = $userId');
    expect(bind.userId).toBe(user.id);
    expect(snapshot).toBe(transaction);
  }
  const [, { bind }] = query.mock.calls.find(([sql]) => sql.includes('m.starts_at >'));
  expect(bind.now).toBe('2030-01-01 00:00:00.123');
});

test('uses the standard error contract when no section can be read', async () => {
  const dashboard = createDashboardService(databaseWith(jest.fn().mockRejectedValue(new Error('private detail'))));
  const app = createApp({ auth: { User: { findByPk: async () => user }, config: { secret } }, dashboard });
  const { body } = await authenticated(app).expect(500);
  expect(body.error.code).toBe('INTERNAL_ERROR');
  expect(JSON.stringify(body)).not.toContain('private detail');
});

test('discards the project section if a list query fails after totals were read', async () => {
  const query = jest.fn(async (sql) => {
    if (sql.includes('COUNT(*) AS total')) return [{ total: 1 }];
    if (sql.includes("p.status = 'active'")) throw new Error('project list unavailable');
    return [];
  });
  const view = await createDashboardService(databaseWith(query), { now })(user);
  expect(view.projects).toBeNull();
  expect(view.meetings).toEqual({ upcoming: [], pendingTotal: 0, pending: [] });
  expect(view.feedback).toEqual([]);
});
