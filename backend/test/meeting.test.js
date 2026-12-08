const { Sequelize, ValidationError } = require('sequelize');
const { defineMeeting } = require('../src/models/meeting');
const { defineProject } = require('../src/models/project');
const { defineUser } = require('../src/models/user');
const { createMeetingService } = require('../src/services/meeting.service');

const database = new Sequelize({ dialect: 'mysql', logging: false });
const Project = defineProject(database, defineUser(database));
const Meeting = defineMeeting(database, Project);
const startsAt = new Date('2035-03-02T09:00:00.001+03:00');
const endsAt = new Date(startsAt.getTime() + 1);
const input = { projectId: 1, startsAt, endsAt, createdAt: startsAt, updatedAt: startsAt };

afterAll(() => database.close());

test('keeps millisecond boundaries and links only to the project', async () => {
  const meeting = Meeting.build(input);
  await meeting.validate();
  expect(meeting.status).toBe('pending');
  expect(meeting.startsAt.toISOString()).toBe('2035-03-02T06:00:00.001Z');
  expect(Meeting.associations.project.target).toBe(Project);
  expect(Project.associations.meetings.target).toBe(Meeting);
});

test.each([
  { projectId: 0 }, { projectId: 4294967296 }, { startsAt: null }, { startsAt: new Date(NaN) },
  { startsAt: new Date('0999-12-31T23:59:59.999Z') }, { endsAt: new Date('+010000-01-01T00:00:00Z') },
  { startsAt: endsAt }, { endsAt: new Date(startsAt.getTime() - 1) }, { status: 'Pending' }, { status: 'pending ' },
  { requestNote: '🎓'.repeat(16384) }, { requestNote: '\u200b\u0000' },
  { status: 'rejected', decisionNote: '\u2800' }, { status: 'completed', outcome: null },
])('rejects malformed meeting data (%#)', async (fields) => {
  await expect(Meeting.build({ ...input, ...fields }).validate()).rejects.toThrow(ValidationError);
});

test('accepts meaningful Unicode notes and valid final-state values', async () => {
  await Meeting.build({ ...input, status: 'rejected', decisionNote: 'Önerilen gün uygun değil. 📚' }).validate();
  await Meeting.build({ ...input, status: 'completed', outcome: 'Kaynaklar belirlendi. 資料' }).validate();
});

test.each([undefined, null, false, 1, 'approve', [], new Date(), () => {}])(
  'rejects non-object meeting inputs before opening a transaction (%#)', async (body) => {
    const transaction = jest.fn();
    const service = createMeetingService({ Meeting: { sequelize: { transaction } } });
    const invalid = { status: 400, code: 'VALIDATION_ERROR' };
    await expect(service.request({ id: 1, role: 'student' }, 1, body)).rejects.toMatchObject(invalid);
    await expect(service.updateStatus({ id: 2, role: 'advisor' }, 1, body)).rejects.toMatchObject(invalid);
    expect(transaction).not.toHaveBeenCalled();
  },
);

test.each([undefined, null, 1, false, ['approve'], { toString: () => 'approve' }, Symbol('approve'), 'Approved', 'toString'])(
  'rejects unrecognized or non-string meeting actions without coercion (%#)', async (action) => {
    const transaction = jest.fn();
    const service = createMeetingService({ Meeting: { sequelize: { transaction } } });
    await expect(service.updateStatus({ id: 2, role: 'advisor' }, 1, { action })).rejects.toMatchObject({
      status: 400, code: 'VALIDATION_ERROR',
    });
    expect(transaction).not.toHaveBeenCalled();
  },
);
