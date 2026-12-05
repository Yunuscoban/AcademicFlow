export class AuthError extends Error {
  constructor(code, status = 0, retryAfter = null) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function fetchAuthResponse(path, { method, body, signal }) {
  if (signal?.aborted) throw new AuthError('NETWORK_ERROR');

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 8000);
  try {
    const response = await fetch(`/api/auth/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const payload = response.status === 204 ? null : await response.json().catch((error) => {
      if (controller.signal.aborted) throw error;
      return null;
    });
    return { response, payload };
  } catch {
    throw new AuthError('NETWORK_ERROR');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

async function authRequest(path, { method = 'GET', body, signal } = {}) {
  const { response, payload } = await fetchAuthResponse(path, { method, body, signal });
  if (response.status === 204 && path === 'logout') return;

  if (!response.ok) {
    const retryAfter = response.headers.get('Retry-After');
    throw new AuthError(payload?.error?.code, response.status,
      /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) : null);
  }

  const user = payload?.data;
  if (path === 'logout' || !Number.isInteger(user?.id) || user.id < 1
    || typeof user.fullName !== 'string' || typeof user.email !== 'string'
    || !['student', 'advisor'].includes(user.role)) {
    throw new AuthError('UNEXPECTED_RESPONSE', response.status);
  }

  return { id: user.id, fullName: user.fullName, email: user.email, role: user.role };
}

export const authApi = {
  me: (signal) => authRequest('me', { signal }),
  login: (body) => authRequest('login', { method: 'POST', body }),
  register: (body, signal) => authRequest('register', { method: 'POST', body, signal }),
  logout: () => authRequest('logout', { method: 'POST' }),
};

export function authErrorMessage(error, action) {
  if (error.code === 'NETWORK_ERROR') {
    return 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.';
  }
  if (error.status === 429) {
    return Number.isFinite(error.retryAfter) && error.retryAfter > 0
      ? `Çok fazla deneme yapıldı. Yaklaşık ${Math.ceil(error.retryAfter / 60)} dakika sonra tekrar deneyin.`
      : 'Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.';
  }
  if (error.status === 403) {
    return error.code === 'INVALID_ORIGIN'
      ? 'Bu adresten işlem yapılamıyor. Uygulamayı yapılandırılmış adresinden açın.'
      : 'Bu işlem için yetkiniz yok.';
  }
  if (action === 'login' && error.status === 401) return 'E-posta adresi veya parola hatalı.';
  if (action === 'register' && error.status === 409) return 'Bu e-posta adresi zaten kayıtlı.';
  if (error.status === 400) return 'Bilgilerinizi kontrol edip tekrar deneyin.';
  if (error.code === 'SESSION_UNCONFIRMED') {
    return 'Oturum doğrulanamadı. Tarayıcı çerez ayarlarını kontrol edip tekrar deneyin.';
  }
  return 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
