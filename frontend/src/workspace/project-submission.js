export function projectSubmission(studentId, getStorage = () => globalThis.sessionStorage) {
  const slot = `academicflow:project-submission:${studentId}`;
  let key;

  const isKey = (value) => /^[0-9a-f]{32}$/.test(value);

  return {
    hasPending() {
      try { return Boolean(key || isKey(getStorage()?.getItem(slot))); } catch { return Boolean(key); }
    },
    getKey() {
      try {
        const storage = getStorage();
        const saved = storage.getItem(slot);
        if (isKey(saved)) {
          if (key && key !== saved) return null;
          key = saved;
        } else {
          const candidate = key ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
            (byte) => byte.toString(16).padStart(2, '0')).join('');
          storage.setItem(slot, candidate);
          // Only send the request once the key can be recovered after a reload.
          if (storage.getItem(slot) !== candidate) return null;
          key = candidate;
        }
        return key;
      } catch {
        return null;
      }
    },
    clear() {
      try {
        const storage = getStorage();
        storage.removeItem(slot);
        if (storage.getItem(slot) !== null) return false;
        key = undefined;
        return true;
      } catch {
        return false;
      }
    },
  };
}
