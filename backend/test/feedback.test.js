const { Sequelize } = require('sequelize');
const { defineFeedback } = require('../src/models/feedback');
const { defineProject } = require('../src/models/project');
const { defineUser } = require('../src/models/user');
const { readFeedbackInput } = require('../src/validation/feedback.validation');

const database = new Sequelize({ dialect: 'mysql', logging: false });
const User = defineUser(database);
const Project = defineProject(database, User);
const Feedback = defineFeedback(database, Project, User);
const createdAt = new Date('2035-03-02T09:00:00.123Z');

afterAll(() => database.close());

test('uses planned columns, associate aliases and a creation-only timestamp', () => {
  expect(Feedback.tableName).toBe('feedback');
  expect(Object.keys(Feedback.getAttributes())).toEqual(['id', 'projectId', 'advisorId', 'body', 'createdAt', 'requestKey']);
  expect(Feedback.getAttributes().createdAt.field).toBe('created_at');
  expect(Feedback.associations.project.target).toBe(Project);
  expect(Feedback.associations.advisor.target.name).toBe(User.name);
  expect(Project.associations.feedback.target).toBe(Feedback);
});

test.each(['', ' \t\n', '\u200b\u2800\0\u0301', '\uD801', '😀'.repeat(16384)])(
  'rejects invalid content consistently in the input validator and model',
  async (body) => {
    expect(() => readFeedbackInput({ body })).toThrow(expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }));
    await expect(Feedback.build({ projectId: 1, advisorId: 2, body, createdAt }).validate())
      .rejects.toMatchObject({ errors: [expect.objectContaining({ path: 'body' })] });
  },
);

test.each([undefined, null, [], new Date(), {}, { body: 10 }, { body: 'Metin', advisorId: 4 }])(
  'rejects malformed input or an attempted author field',
  (input) => {
    expect(() => readFeedbackInput(input)).toThrow(expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }));
  },
);

test('preserves valid Unicode and accepts exactly the TEXT UTF-8 limit', async () => {
  const body = ' Öğrenci 👩‍💻\nİlerleme: e\u0301 📚 ';
  expect(readFeedbackInput({ body })).toBe(body);
  const entry = Feedback.build({ projectId: 1, advisorId: 2, body: '😀'.repeat(16383) + 'abc', createdAt });
  await expect(entry.validate()).resolves.toBe(entry);
});

test('accepts new standalone emoji and preserves combining sequences in model and service input', async () => {
  for (const body of ['\u{1FAEA}', '\u{1FAE9}', 'e\u0301', 'اَلْعَرَبِيَّةُ']) {
    expect(readFeedbackInput({ body })).toBe(body);
    const entry = Feedback.build({ projectId: 1, advisorId: 2, body, createdAt });
    await expect(entry.validate()).resolves.toBe(entry);
    expect(entry.body).toBe(body);
  }
});
