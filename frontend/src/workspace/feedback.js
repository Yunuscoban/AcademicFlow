import { validProjectText } from './projects.js';
import { storedSubmission } from './stored-submission.js';

export const feedbackByteLimit = 65535;
export const feedbackPageSize = 10;
const encoder = new TextEncoder();
const instant = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long' });
const clock = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });

export const feedbackByteLength = (body) => encoder.encode(body).length;
export const formatFeedbackDate = (value) => instant.format(new Date(value));
export const formatFeedbackTime = (value) => clock.format(new Date(value));

export function validateFeedback(body, bytes = feedbackByteLength(body)) {
  if (bytes > feedbackByteLimit) return 'Metin 65.535 baytı aşıyor. Göndermeden önce kısaltın.';
  if (!validProjectText(body, feedbackByteLimit)) return 'Geçerli ve okunabilir bir geri bildirim metni yazın.';
  return '';
}

export function feedbackSubmission(userId, projectId, getStorage = () => globalThis.sessionStorage) {
  const slot = `academicflow:feedback-submission:${userId}:${projectId}`;
  const submission = storedSubmission(slot, {
    validBody: (payload, id) => id === projectId && typeof payload?.body === 'string' &&
      Object.keys(payload).length === 1 && !validateFeedback(payload.body),
    sameBody: (previous, next) => previous.body === next.body,
  }, getStorage);

  return {
    ...submission,
    verifyStorage(body) {
      try {
        const storage = getStorage();
        const current = storage.getItem(slot);
        const probe = `${slot}:probe`;
        // Match a new record's size without writing draft text. A saved record needs no extra space.
        const size = current === null ? JSON.stringify({ key: '0'.repeat(32), projectId, body: { body } }).length : 1;
        const value = '0'.repeat(size);
        try {
          storage.setItem(probe, value);
          return storage.getItem(probe) === value;
        } finally {
          storage.removeItem(probe);
        }
      } catch {
        return false;
      }
    },
  };
}
