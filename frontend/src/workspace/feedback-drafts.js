const drafts = new Map();

function warnBeforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

export function readFeedbackDraft(userId, projectId) {
  return drafts.get(userId)?.get(projectId) ?? '';
}

export function writeFeedbackDraft(userId, projectId, body) {
  const projects = drafts.get(userId) ?? new Map();
  if (body) {
    if (!drafts.size) globalThis.window?.addEventListener('beforeunload', warnBeforeUnload);
    projects.set(projectId, body);
    drafts.set(userId, projects);
  } else {
    projects.delete(projectId);
    if (!projects.size) clearFeedbackDrafts(userId);
  }
}

export function hasFeedbackDrafts(userId) {
  return drafts.has(userId);
}

export function clearFeedbackDrafts(userId) {
  drafts.delete(userId);
  if (!drafts.size) globalThis.window?.removeEventListener('beforeunload', warnBeforeUnload);
}
