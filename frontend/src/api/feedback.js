import { projectPath, workspaceApi, WorkspaceError } from './workspace.js';

export const feedbackPath = (id) => `${projectPath(id)}/feedback`;

export async function sendFeedback(projectId, body, key, signal) {
  const { data } = await workspaceApi.send(feedbackPath(projectId), {
    method: 'POST', body, headers: { 'Idempotency-Key': key }, signal,
  });
  if (data.projectId !== projectId || data.body !== body.body) throw new WorkspaceError('UNEXPECTED_RESPONSE');
  return data;
}

export async function readFeedbackPage(path, { page, entryId }, signal, read = workspaceApi.read) {
  const first = await read(`${path}?page=${page}`, signal);
  if (!entryId) return first;
  let result = first;
  // A recovered entry can be older than the first page.
  while (!result.data.some(({ id }) => id === entryId)) {
    const { page, pageSize, total } = result.meta;
    if (!result.data.length || page * pageSize >= total) return first;
    if (signal?.aborted) throw signal.reason;
    result = await read(`${path}?page=${page + 1}`, signal);
  }
  return result;
}
