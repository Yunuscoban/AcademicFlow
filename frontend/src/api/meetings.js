import { projectPath, workspaceApi, WorkspaceError } from './workspace.js';
import { istanbulDay, meetingQuery, meetingStatuses, shiftDay } from '../workspace/meetings.js';

const meetingPath = (id) => `/meetings/${encodeURIComponent(id)}`;
const list = (filters, signal) => workspaceApi.read('/meetings' + meetingQuery(filters), signal);

async function write(path, options, field, id) {
  const result = await workspaceApi.send(path, options);
  const meeting = result.data;
  if (meeting[field] !== id || !Object.hasOwn(meetingStatuses, meeting.status) ||
    !Number.isFinite(Date.parse(meeting.startsAt)) || !Number.isFinite(Date.parse(meeting.endsAt))) {
    throw new WorkspaceError('UNEXPECTED_RESPONSE');
  }
  return result;
}

export const meetingsApi = {
  list,
  create: (id, body, key, signal) => write(`${projectPath(id)}/meetings`, {
    method: 'POST', body, headers: { 'Idempotency-Key': key }, signal,
  }, 'projectId', id),
  changeStatus: (id, body, signal) => write(`${meetingPath(id)}/status`, { method: 'PATCH', body, signal }, 'id', id),
};

export async function scanPages(read, visit, signal) {
  const pageSize = 50;
  for (let page = 1; ; page += 1) {
    if (signal?.aborted) throw signal.reason;
    const { data, meta } = await read({ page, pageSize }, signal);
    if (signal?.aborted) throw signal.reason;
    if (visit(data) || data.length === 0 || page * pageSize >= meta.total) return;
  }
}

export async function loadMeetingWeek(week, signal, read = list) {
  const end = shiftDay(week, 7);
  const records = new Map();
  await scanPages(read, (items) => {
    for (const meeting of items) {
      const day = istanbulDay(meeting.startsAt);
      if (day >= week && day < end) records.set(meeting.id, meeting);
    }
    // The API returns the newest start times first. Earlier pages cannot add more starts to this week.
    return items.length > 0 && istanbulDay(items.at(-1).startsAt) < week;
  }, signal);
  return Array.from(records.values()).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id - b.id);
}

export async function loadUpcomingMeeting(_path, signal) {
  const now = Date.now();
  let next;
  await scanPages((filters, nextSignal) => list({ ...filters, status: 'approved' }, nextSignal), (items) => {
    for (const meeting of items) {
      if (Date.parse(meeting.startsAt) > now) next = meeting;
    }
    return items.length > 0 && Date.parse(items.at(-1).startsAt) <= now;
  }, signal);
  return next ?? null;
}

export async function reloadMeeting(meeting, signal) {
  let current;
  await scanPages((filters, nextSignal) => list({ ...filters, projectId: meeting.projectId }, nextSignal), (items) => {
    current = items.find(({ id }) => id === meeting.id);
    return Boolean(current);
  }, signal);
  return current ?? null;
}

export async function loadProjectChoices(path, signal) {
  const projects = new Map();
  await scanPages(({ page, pageSize }, nextSignal) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    return workspaceApi.read(`${path}?${params}`, nextSignal);
  }, (items) => {
    for (const { id, title, status } of items) projects.set(id, { id, title, status });
  }, signal);
  return Array.from(projects.values());
}
