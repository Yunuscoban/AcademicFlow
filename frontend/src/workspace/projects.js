export const projectTypes = { thesis: 'Tez', graduation_project: 'Bitirme projesi' };
export const projectStatuses = { pending: 'Beklemede', active: 'Etkin', rejected: 'Reddedildi', completed: 'Tamamlandı' };
export const projectLimits = { title: 200, description: 5000, decisionNote: 2000 };

const loneSurrogate = /[\uD800-\uDFFF]/u;
const visibleText = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{C}\p{M}\u2800]/u;
const projectDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

export function validProjectText(value, limit) {
  return !loneSurrogate.test(value) && visibleText.test(value) && [...value].length <= limit;
}

export function positiveId(value) {
  return /^\d{1,10}$/.test(value) && Number(value) >= 1 && Number(value) <= 4294967295;
}

export function projectPermissions(role, status) {
  const student = role === 'student';
  const advisor = role === 'advisor';
  return {
    edit: student && ['pending', 'rejected'].includes(status),
    assignAdvisor: student && status === 'pending',
    resubmit: student && status === 'rejected',
    decision: advisor && status === 'pending',
    tracking: advisor && status === 'active',
  };
}

export function projectFilters(params) {
  const q = params.get('q') ?? '';
  const type = params.get('type');
  const status = params.get('status');
  const page = params.get('page');
  const pageSize = params.get('pageSize');
  return {
    q: q && validProjectText(q, projectLimits.title) && !/\p{Cc}/u.test(q) ? q.trim() : '',
    type: Object.hasOwn(projectTypes, type) ? type : '',
    status: Object.hasOwn(projectStatuses, status) ? status : '',
    page: positiveId(page) ? Number(page) : 1,
    pageSize: positiveId(pageSize) && Number(pageSize) <= 50 ? Number(pageSize) : 10,
  };
}

export function projectQuery({ q, type, status, page, pageSize }) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (type) params.set('type', type);
  if (status) params.set('status', status);
  if (page > 1) params.set('page', page);
  if (pageSize && pageSize !== 10) params.set('pageSize', pageSize);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function validateProjectFields(values, canAssign, original) {
  const errors = {};
  const data = {};
  const changed = (field) => !original || (values[field] !== undefined && values[field] !== String(original[field]));
  if (changed('title')) {
    const title = values.title.trim();
    if (!validProjectText(title, projectLimits.title)) errors.title = '1–200 karakterli bir başlık girin.';
    else if (title !== original?.title) data.title = title;
  }
  if (changed('description')) {
    const description = values.description.trim();
    if (!validProjectText(description, projectLimits.description)) errors.description = '1–5000 karakterli bir açıklama girin.';
    else if (description !== original?.description) data.description = description;
  }
  if (changed('type')) {
    if (!Object.hasOwn(projectTypes, values.type)) errors.type = 'Proje türünü seçin.';
    else data.type = values.type;
  }
  if (canAssign && changed('advisorId')) {
    if (!positiveId(values.advisorId)) errors.advisorId = 'Bir danışman seçin.';
    else if (Number(values.advisorId) !== original?.advisorId) data.advisorId = Number(values.advisorId);
  }
  return { errors, data };
}

export function actionPayload(action, value, project) {
  const text = value.trim();
  switch (action) {
    case 'approve':
    case 'reject': {
      if (action === 'reject' && !text) return { error: 'Ret gerekçesini yazın.' };
      if ((action === 'reject' || text) && !validProjectText(text, projectLimits.decisionNote)) {
        return { error: 'En fazla 2000 karakterlik okunabilir bir metin girin.' };
      }
      return { data: { action, expectedRevision: project.revision, ...(text ? { decisionNote: text } : {}) } };
    }
    case 'resubmit':
      return positiveId(text) ? { data: { action, advisorId: Number(text) } } : { error: 'Bir danışman seçin.' };
    case 'update_progress':
      if (text === '100') return { error: 'İlerlemeyi %100 yapmak için “Projeyi tamamla” işlemini kullanın.' };
      return /^\d{1,2}$/.test(text) ? { data: { action, progress: Number(text) } } : { error: '0–99 arasında bir tam sayı girin.' };
    default:
      return { data: { action } };
  }
}

export const formatProjectDate = (date) => projectDate.format(new Date(date));
