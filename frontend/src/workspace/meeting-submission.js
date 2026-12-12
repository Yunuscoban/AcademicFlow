import { istanbulDateTime } from './meetings.js';
import { storedSubmission } from './stored-submission.js';

const dateFields = ['startsAt', 'endsAt'];
const bodyFields = [...dateFields, 'requestNote'];

export function meetingSubmission(userId, getStorage) {
  return storedSubmission(`academicflow:meeting-submission:${userId}`, {
    validBody: (body) => body &&
      dateFields.every((key) => typeof body[key] === 'string' && istanbulDateTime(body[key].slice(0, 16)) === body[key]) &&
      (body.requestNote === null || typeof body.requestNote === 'string'),
    sameBody: (previous, next) => bodyFields.every((key) => previous[key] === next[key]),
  }, getStorage);
}
