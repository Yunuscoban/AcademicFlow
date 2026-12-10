const { readProjectId } = require('../validation/project.validation');
const { readFeedbackKey, readFeedbackList } = require('../validation/feedback.validation');

function createFeedbackController(service) {
  return {
    async list(request, response) {
      const projectId = readProjectId(request.params.projectId);
      return response.json(await service.list(request.user, projectId, readFeedbackList(request.originalUrl)));
    },
    async create(request, response) {
      const projectId = readProjectId(request.params.projectId);
      const requestKey = readFeedbackKey(request.get('Idempotency-Key'));
      const entry = await service.create(request.user, projectId, request.body, { requestKey });
      return response.status(201).json({ data: entry });
    },
  };
}

module.exports = { createFeedbackController };
