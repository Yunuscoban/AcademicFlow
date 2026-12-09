import { positiveId, validProjectText } from './projects.js';

export const meetingStatuses = {
  pending: 'Onay bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi',
  cancelled: 'İptal edildi', completed: 'Tamamlandı',
};

const timeZone = 'Europe/Istanbul';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const offsetFormat = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'longOffset' });
const clock = new Intl.DateTimeFormat('tr-TR', { timeZone, hour: '2-digit', minute: '2-digit' });
const fullDate = new Intl.DateTimeFormat('tr-TR', { timeZone, dateStyle: 'long' });
const weekday = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', weekday: 'long' });
const dateLabel = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const weekRange = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const dayMs = 86400000;

export function istanbulDay(value = Date.now()) {
  const parts = Object.fromEntries(calendar.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return [parts.year.padStart(4, '0'), parts.month, parts.day].join('-');
}

const midnight = (day) => new Date(day + 'T00:00:00Z');

export function validDay(day) {
  const date = midnight(day);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '1000-01-01' &&
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function shiftDay(day, count) {
  return new Date(midnight(day).getTime() + count * dayMs).toISOString().split('T')[0];
}

export function monday(day) {
  return shiftDay(day, -((midnight(day).getUTCDay() + 6) % 7));
}

export function dayLabel(day) { return dateLabel.format(midnight(day)); }
export function weekdayLabel(day) { return weekday.format(midnight(day)); }
export function weekLabel(day) { return weekRange.formatRange(midnight(day), midnight(shiftDay(day, 6))); }
export function meetingDate(value) { return fullDate.format(new Date(value)); }

export function timeRange(meeting) {
  const start = clock.format(new Date(meeting.startsAt));
  const end = clock.format(new Date(meeting.endsAt));
  return istanbulDay(meeting.startsAt) === istanbulDay(meeting.endsAt) ? `${start}–${end}` : `${start} – ${meetingDate(meeting.endsAt)}, ${end}`;
}

function offsetAt(instant) {
  const name = offsetFormat.formatToParts(instant).find(({ type }) => type === 'timeZoneName').value;
  return name === 'GMT' ? '+00:00' : name.slice(3).replace('−', '-');
}

export function istanbulDateTime(value) {
  if (typeof value !== 'string' || value.length !== 16 ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || !validDay(value.slice(0, 10))) return null;
  const wallTime = Date.parse(value + 'Z');
  // Check both sides of a possible timezone transition to reject skipped and ambiguous wall times.
  const offsets = new Set([offsetAt(wallTime - dayMs), offsetAt(wallTime), offsetAt(wallTime + dayMs)]);
  const candidates = [...offsets].filter((offset) => {
    // Historical Istanbul offsets may include seconds, which the API's ISO format cannot express.
    if (!/^[+-]\d{2}:\d{2}$/.test(offset)) return false;
    const instant = Date.parse(value + offset);
    const utcYear = new Date(instant).getUTCFullYear();
    return utcYear >= 1000 && utcYear <= 9999 && offsetAt(instant) === offset;
  });
  return candidates.length === 1 ? value + candidates[0] : null;
}

export function restoredFields(submission, projectId) {
  if (!submission) return { projectId: projectId || '', startsAt: '', endsAt: '', requestNote: '' };
  return {
    projectId: String(submission.projectId),
    startsAt: submission.body.startsAt.slice(0, 16),
    endsAt: submission.body.endsAt.slice(0, 16),
    requestNote: submission.body.requestNote ?? '',
  };
}

export function meetingFilters(params) {
  const id = params.get('projectId');
  const status = params.get('status');
  const page = params.get('page');
  const week = params.get('week');
  return {
    projectId: positiveId(id) ? String(Number(id)) : '',
    status: Object.hasOwn(meetingStatuses, status) ? status : '',
    page: positiveId(page) ? Number(page) : 1,
    view: params.get('view') === 'list' ? 'list' : 'week',
    week: week && validDay(week) && week >= '1001-01-01' && week <= '9998-12-31' ? monday(week) : monday(istanbulDay()),
  };
}

export function meetingQuery({ projectId, status, page, pageSize, view, week } = {}) {
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (status) params.set('status', status);
  if (page > 1) params.set('page', page);
  if (pageSize) params.set('pageSize', pageSize);
  if (view === 'list') params.set('view', view);
  if (week) params.set('week', week);
  return params.size ? '?' + params : '';
}

export function meetingActions(role, meeting, now = Date.now()) {
  const starts = Date.parse(meeting.startsAt);
  if (role === 'student') return meeting.status === 'pending' || (meeting.status === 'approved' && starts > now) ? ['cancel'] : [];
  if (role !== 'advisor') return [];
  if (meeting.status === 'pending') return starts > now ? ['approve', 'reject'] : ['reject'];
  if (meeting.status === 'approved') return Date.parse(meeting.endsAt) < now ? ['complete', 'cancel'] : ['cancel'];
  return [];
}

export function hasVisibleConflict(meeting, records) {
  return meeting.status === 'pending' && records.some((candidate) => candidate.status === 'approved' &&
    candidate.startsAt < meeting.endsAt && candidate.endsAt > meeting.startsAt);
}

export function validMeetingNote(text) {
  return validProjectText(text, 65535) && new TextEncoder().encode(text).length <= 65535;
}

export function fitsMeetingBody(body) {
  return new TextEncoder().encode(JSON.stringify(body)).length <= 64 * 1024;
}

export function readMeetingDraft(fields) {
  const startsAt = fields.startsAt && istanbulDateTime(fields.startsAt);
  const endsAt = fields.endsAt && istanbulDateTime(fields.endsAt);
  const requestNote = fields.requestNote.trim();
  const errors = {};
  if (!positiveId(fields.projectId)) errors.projectId = 'Etkin bir proje seçin.';
  if (!startsAt) errors.startsAt = 'Geçerli bir başlangıç tarihi ve saati girin.';
  if (!endsAt) errors.endsAt = 'Geçerli bir bitiş tarihi ve saati girin.';
  else if (startsAt && Date.parse(endsAt) <= Date.parse(startsAt)) errors.endsAt = 'Bitiş saati başlangıçtan sonra olmalıdır.';
  const body = { startsAt, endsAt, requestNote: requestNote || null };
  if (requestNote && (!validMeetingNote(requestNote) || !fitsMeetingBody(body))) errors.requestNote = 'Geçerli ve daha kısa bir görüşme notu girin.';
  return { errors, body };
}

export function meetingErrorMessage(error, fallback) {
  return ({
    MEETING_TIME_CONFLICT: 'Bu saat aralığı, katılımcılardan birinin onaylı görüşmesiyle çakışıyor.',
    MEETING_START_PASSED: 'Görüşmenin başlangıç saati geçti.',
    INVALID_MEETING_STATE: 'Görüşmenin güncel durumu bu işleme izin vermiyor.',
    INVALID_PROJECT_STATE: 'Görüşme talebi yalnızca etkin bir proje için gönderilebilir.',
    MEETING_REQUEST_CONFLICT: 'Bu talep anahtarı farklı bir kayıtla eşleşiyor. Yeni talep açmadan önce görüşme listenizi kontrol edin.',
  })[error.code] ?? fallback(error);
}
