const { readMeetingList } = require('../validation/meeting.validation');

function createMeetingListHandler(service) {
  return async (request, response) => {
    const result = await service.list(request.user, readMeetingList(request.originalUrl));
    return response.json(result);
  };
}

module.exports = { createMeetingListHandler };
