import { requestJson } from './http.js';

export class WorkspaceError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function request(path, options) {
  const { response, payload } = await requestJson(`/api${path}`, options)
    .catch(() => { throw new WorkspaceError('NETWORK_ERROR'); });
  if (!response.ok) throw new WorkspaceError(payload?.error?.code, response.status);
  if (response.status === 204 && options?.method === 'DELETE') return;
  if (options?.method === 'POST' && (response.status !== 201 || !Number.isInteger(payload?.data?.id) || payload.data.id < 1)) {
    throw new WorkspaceError('UNEXPECTED_RESPONSE', response.status);
  }
  if (payload?.data == null) throw new WorkspaceError('UNEXPECTED_RESPONSE', response.status);
  return payload;
}

export const projectPath = (id) => `/projects/${encodeURIComponent(id)}`;

export const workspaceApi = {
  read: (path, signal) => request(path, { signal }),
  send: request,
  create: (body, key, signal) => request('/projects', {
    method: 'POST', body, headers: { 'Idempotency-Key': key }, signal,
  }),
  edit: (id, body, signal) => request(projectPath(id), { method: 'PATCH', body, signal }),
  track: (id, body, signal) => request(`${projectPath(id)}/tracking`, { method: 'PATCH', body, signal }),
  remove: (id, signal) => request(projectPath(id), { method: 'DELETE', signal }),
};

export function workspaceErrorMessage(error) {
  if (error.status === 401) return 'Oturum doğrulanamadı. Tekrar giriş yapın.';
  if (error.status === 403) return 'Bu işlem için yetkiniz yok.';
  if (error.status === 404) return 'Bu kayıt bulunamadı veya erişim kapsamınız dışında.';
  if (error.code === 'INVALID_PROJECT_PARTICIPANTS') return 'Seçilen danışman artık atanamıyor. Danışman listesini yenileyip tekrar deneyin.';
  if (error.code === 'INVALID_PROJECT_STATE') return 'Projenin durumu değişti. Güncel durumu inceleyin.';
  if (error.code === 'PROJECT_HAS_OPEN_MEETINGS') return 'Projeyi tamamlamak için önce bekleyen veya onaylanmış görüşmeleri sonuçlandırın.';
  if (error.code === 'PROJECT_SUBMISSION_CONFLICT') return 'Önceki başvuru farklı bilgilerle kaydedilmiş. Proje listenizi kontrol edin veya aynı bilgilerle tekrar gönderin.';
  if (error.code === 'PROJECT_SUBMISSION_GONE') return 'Önceki gönderimde oluşturulan proje artık erişilebilir değil.';
  if (error.status === 400 || error.status === 413) return 'Bilgileri ve alan sınırlarını kontrol edip tekrar deneyin.';
  if (error.code === 'NETWORK_ERROR') return 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.';
  return 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
