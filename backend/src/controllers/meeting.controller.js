const { publicMeeting } = require('../services/meeting.service');
const { readMeetingList, readMeetingRequest, readMeetingId, readMeetingKey } = require('../validation/meeting.validation');

function createMeetingController(service) {
  return {
    async list(request, response) {
      return response.json(await service.list(request.user, readMeetingList(request.originalUrl)));
    },
    async create(request, response) {
      const projectId = readMeetingId(request.params.projectId);
      const requestKey = readMeetingKey(request.get('Idempotency-Key'));
      const meeting = await service.request(request.user, projectId, readMeetingRequest(request.body), { requestKey });
      return response.status(201).json({ data: publicMeeting(meeting) });
    },
    async updateStatus(request, response) {
      const meeting = await service.updateStatus(request.user, readMeetingId(request.params.meetingId), request.body);
      return response.json({ data: publicMeeting(meeting) });
    },
  };
}

module.exports = { createMeetingController };
