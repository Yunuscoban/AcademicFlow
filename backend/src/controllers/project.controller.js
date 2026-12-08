const { readProjectId, readCreation, readSubmissionKey, readEdit, readTracking, readList } = require('../validation/project.validation');

function createProjectController(service) {
  return {
    async listAdvisors(_request, response) {
      return response.json({ data: await service.listAdvisors() });
    },
    async listStudents(request, response) {
      return response.json({ data: await service.listStudents(request.user.id) });
    },
    async list(request, response) {
      return response.json(await service.list(request.user, readList(request.originalUrl)));
    },
    async create(request, response) {
      const input = readCreation(request.body);
      const submissionKey = readSubmissionKey(request.get('Idempotency-Key'));
      const data = await service.create({ ...input, studentId: request.user.id, ...(submissionKey && { submissionKey }) });
      return response.location(`/api/projects/${data.id}`).status(201).json({ data });
    },
    async find(request, response) {
      const data = await service.find(request.user, readProjectId(request.params.projectId));
      return response.json({ data });
    },
    async edit(request, response) {
      const data = await service.edit(request.user, readProjectId(request.params.projectId), readEdit(request.body));
      return response.json({ data });
    },
    async remove(request, response) {
      await service.remove(request.user, readProjectId(request.params.projectId));
      return response.status(204).end();
    },
    async updateTracking(request, response) {
      const data = await service.updateTracking(request.user, readProjectId(request.params.projectId), readTracking(request.body));
      return response.json({ data });
    },
  };
}

module.exports = { createProjectController };
