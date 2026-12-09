import { istanbulDateTime } from './meetings.js';

const validKey = (value) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);

export function meetingSubmission(userId, getStorage = () => globalThis.sessionStorage) {
  const slot = `academicflow:meeting-submission:${userId}`;

  function parse(value) {
    if (value === null) return null;
    const record = JSON.parse(value);
    const body = record?.body;
    if (!validKey(record?.key) || !Number.isInteger(record.projectId) || record.projectId < 1 ||
      !body || !['startsAt', 'endsAt'].every((key) => typeof body[key] === 'string' && istanbulDateTime(body[key].slice(0, 16)) === body[key]) ||
      (body.requestNote !== null && typeof body.requestNote !== 'string')) throw new Error('Invalid stored meeting submission');
    return record;
  }

  return {
    read() {
      try { return parse(getStorage().getItem(slot)); } catch { return null; }
    },
    prepare(projectId, body, expectedKey) {
      try {
        const storage = getStorage();
        const saved = storage.getItem(slot);
        const previous = parse(saved);
        if (previous) {
          const same = previous.projectId === projectId && ['startsAt', 'endsAt', 'requestNote'].every((key) => previous.body[key] === body[key]);
          return same && (!expectedKey || previous.key === expectedKey) ? previous : null;
        }
        const key = expectedKey ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
          (byte) => byte.toString(16).padStart(2, '0')).join('');
        const record = { key, projectId, body };
        const encoded = JSON.stringify(record);
        storage.setItem(slot, encoded);
        return storage.getItem(slot) === encoded ? record : null;
      } catch {
        return null;
      }
    },
    clear(key) {
      try {
        const storage = getStorage();
        const saved = parse(storage.getItem(slot));
        if (saved?.key && saved.key !== key) return false;
        storage.removeItem(slot);
        return storage.getItem(slot) === null;
      } catch {
        return false;
      }
    },
  };
}
