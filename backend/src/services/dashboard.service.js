const { QueryTypes, Transaction } = require('sequelize');

function createDashboardService(database, { now = () => new Date() } = {}) {
  async function readSnapshot({ id, role }, transaction) {
    const student = role === 'student';
    const scope = student ? 'p.student_id = $userId' : 'p.advisor_id = $userId';
    const peer = student ? 'p.advisor_id' : 'p.student_id';
    const attention = student ? 'rejected' : 'pending';
    const currentTime = now();
    const bind = { userId: id };
    const select = (sql, params = bind) => database.query(sql, { bind: params, type: QueryTypes.SELECT, transaction });

    async function projects() {
      const [totals] = await select(`SELECT COUNT(*) AS total, COUNT(CASE WHEN p.status = 'active' THEN 1 END) AS active,
          COUNT(CASE WHEN p.status = 'pending' THEN 1 END) AS pending,
          COUNT(CASE WHEN p.status = 'completed' THEN 1 END) AS completed,
          COUNT(CASE WHEN p.status = 'rejected' THEN 1 END) AS rejected
          ${student ? '' : ", COUNT(DISTINCT CASE WHEN p.status IN ('active', 'completed') THEN p.student_id END) AS students"}
          FROM projects p WHERE ${scope}`);
      const active = await select(`SELECT p.id, p.title, p.progress, u.full_name AS participant
          FROM projects p JOIN users u ON u.id = ${peer}
          WHERE ${scope} AND p.status = 'active' ORDER BY p.updated_at DESC, p.id DESC LIMIT 5`);
      const queue = await select(`SELECT p.id, p.title, u.full_name AS participant
          FROM projects p JOIN users u ON u.id = ${peer}
          WHERE ${scope} AND p.status = $status ORDER BY p.updated_at ${student ? 'DESC' : 'ASC'}, p.id ${student ? 'DESC' : 'ASC'} LIMIT 4`,
        { ...bind, status: attention });
      return { totals, active, queue };
    }

    async function meetings() {
      const fields = `SELECT m.id, m.project_id AS projectId, p.title, m.starts_at AS startsAt, m.ends_at AS endsAt`;
      const source = `FROM projects p JOIN meetings m ON p.id = m.project_id WHERE ${scope}`;
      const upcoming = await select(`${fields} ${source} AND m.status = 'approved' AND m.starts_at > $now
          ORDER BY m.starts_at ASC, m.id ASC LIMIT 4`, { ...bind, now: currentTime.toISOString().slice(0, 23).replace('T', ' ') });
      const pending = await select(`${fields}, COUNT(*) OVER () AS total ${source} AND m.status = 'pending'
          ORDER BY m.starts_at ASC, m.id ASC LIMIT 4`);
      return { upcoming, pendingTotal: pending[0]?.total ?? 0, pending: pending.map(({ total, ...item }) => item) };
    }

    function feedback() {
      return select(`SELECT f.id, f.project_id AS projectId, p.title, u.full_name AS author,
        LEFT(f.body, 220) AS excerpt, CHAR_LENGTH(f.body) > 220 AS truncated, f.created_at AS createdAt
        FROM projects p JOIN feedback f ON f.project_id = p.id JOIN users u ON u.id = f.advisor_id
        WHERE ${scope} ORDER BY f.created_at DESC, f.id DESC LIMIT 4`);
    }

    const data = { asOf: currentTime.toISOString() };
    let firstError;
    for (const [section, read] of Object.entries({ projects, meetings, feedback })) {
      try {
        data[section] = await read();
      } catch (error) {
        firstError ??= error;
        data[section] = null;
      }
    }
    if (!data.projects && !data.meetings && !data.feedback) throw firstError;
    return data;
  }

  return (actor) => database.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    (transaction) => readSnapshot(actor, transaction));
}

module.exports = { createDashboardService };
