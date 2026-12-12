const validKey = (value) => typeof value === 'string' && value.length === 32 && /^[0-9a-f]+$/.test(value);

export function storedSubmission(slot, { validBody, sameBody }, getStorage = () => globalThis.sessionStorage) {
  function parse(value) {
    if (value === null) return null;
    const record = JSON.parse(value);
    if (!validKey(record?.key) || !Number.isInteger(record.projectId) || record.projectId < 1 ||
      !validBody(record.body, record.projectId)) throw new Error('Invalid stored submission');
    return record;
  }

  function inspect() {
    try { return { record: parse(getStorage().getItem(slot)), unavailable: false }; }
    catch { return { record: null, unavailable: true }; }
  }

  return {
    inspect,
    read: () => inspect().record,
    prepare(projectId, body, expectedKey) {
      try {
        const storage = getStorage();
        const previous = parse(storage.getItem(slot));
        if (previous) {
          const same = previous.projectId === projectId && sameBody(previous.body, body);
          return same && (!expectedKey || previous.key === expectedKey) ? previous : null;
        }
        const key = expectedKey ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
          (byte) => byte.toString(16).padStart(2, '0')).join('');
        if (!validKey(key) || !Number.isInteger(projectId) || projectId < 1 || !validBody(body, projectId)) return null;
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
