const { Sequelize, ValidationError } = require('sequelize');
const { defineProject } = require('../src/models/project');
const { defineUser } = require('../src/models/user');

const database = new Sequelize({ dialect: 'mysql', logging: false });
const Project = defineProject(database, defineUser(database));
const input = {
  studentId: 1,
  advisorId: 2,
  title: 'Project title',
  description: 'Project description',
  type: 'thesis',
};

afterAll(() => database.close());

test('a valid project defaults to pending and zero progress', async () => {
  const project = Project.build(input);
  await project.validate();
  expect(project).toMatchObject({ status: 'pending', progress: 0 });
});

test('text lengths count Unicode code points and a decision note can be null', async () => {
  await Project.build({
    ...input, title: '🎓'.repeat(200), description: 'ş'.repeat(5000), decisionNote: null,
    type: 'graduation_project', status: 'completed', progress: 100,
  }).validate();
});

test.each([
  ['studentId', null], ['advisorId', 0], ['advisorId', 4294967296],
  ['title', undefined], ['title', ' \t\n'], ['title', '🎓'.repeat(201)],
  ['description', undefined], ['description', 'ş'.repeat(5001)],
  ['type', undefined], ['type', 'THESIS'],
  ['type', 1], ['type', '2'], ['type', 'thesis '], ['type', ['thesis']],
  ['status', 'archived'], ['status', null],
  ['status', 1], ['status', 'ACTIVE'], ['status', 'pending '],
  ['progress', -1], ['progress', 101], ['progress', 1.5],
  ['progress', '20'], ['description', '\t\r\n'], ['description', '\u0085'],
  ['decisionNote', 'ş'.repeat(2001)], ['decisionNote', ' '],
  ['decisionNote', '\uFEFF'],
])('rejects invalid %s input (%#)', async (field, value) => {
  await expect(Project.build({ ...input, [field]: value }).validate()).rejects.toMatchObject({
    name: 'SequelizeValidationError',
    errors: expect.arrayContaining([expect.objectContaining({ path: field })]),
  });
});

test('requires different student and advisor IDs', async () => {
  await expect(Project.build({ ...input, advisorId: input.studentId }).validate()).rejects.toThrow(ValidationError);
});
