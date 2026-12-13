import { projectPath } from '../api/workspace.js';

const titles = {
  project_submitted: 'Yeni proje başvurusu',
  project_resubmitted: 'Proje başvurusu yeniden gönderildi',
  project_assigned: 'Yeni danışmanlık ataması',
  project_approved: 'Proje başvurunuz onaylandı',
  project_rejected: 'Proje başvurunuz reddedildi',
  project_progress_changed: 'Proje ilerlemesi güncellendi',
  project_completed: 'Proje tamamlandı',
  meeting_requested: 'Yeni görüşme talebi',
  meeting_approved: 'Görüşme talebiniz onaylandı',
  meeting_rejected: 'Görüşme talebiniz reddedildi',
  meeting_cancelled: 'Görüşme iptal edildi',
  meeting_completed: 'Görüşme tamamlandı',
  feedback_created: 'Yeni danışman geri bildirimi',
};
const dateFormat = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short',
});
const statuses = new Set(['all', 'read', 'unread']);
const validId = (value) => Number.isInteger(value) && value > 0 && value <= 4294967295;

export const unreadNotificationPath = '/notifications/unread-count';
export const notificationPreview = 'notification-preview';
export const notificationPageSize = 10;
export const notificationRefreshMs = 30_000;

export function notificationPage(params) {
  const status = params.get('status');
  const page = params.get('page');
  return { status: statuses.has(status) ? status : 'all', page: /^\d{1,10}$/.test(page) && validId(Number(page)) ? Number(page) : 1 };
}

export function notificationQuery({ status = 'all', page = 1 } = {}) {
  const params = new URLSearchParams();
  if (status !== 'all') params.set('status', status);
  if (page > 1) params.set('page', page);
  return params.toString();
}

export const notificationListPath = (options) => `/notifications${options ? `?${options}` : ''}`;

export function notificationPresentation({ type, target }) {
  if (!Object.hasOwn(titles, type) || !validId(target?.projectId)) {
    return { title: 'Bildirim hedefi kullanılamıyor', icon: 'unavailable', href: null };
  }
  const icon = type.startsWith('meeting_') ? 'meeting' : type === 'feedback_created' ? 'feedback' : 'project';
  if (target.kind !== icon || (icon === 'meeting' && !validId(target.meetingId)) || (icon === 'feedback' && !validId(target.feedbackId))) {
    return { title: 'Bildirim hedefi kullanılamıyor', icon: 'unavailable', href: null };
  }
  const project = projectPath(target.projectId);
  const href = icon === 'meeting' ? `/meetings?projectId=${target.projectId}&view=list`
    : icon === 'feedback' ? `${project}/feedback` : project;
  return { title: titles[type], icon, href, projectTitle: target.projectTitle };
}

export const notificationDate = (value) => dateFormat.format(new Date(value));
export const notificationBadge = (count) => count > 99 ? '99+' : count > 0 ? String(count) : null;
