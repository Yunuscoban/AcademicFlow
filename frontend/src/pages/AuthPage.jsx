import { useLayoutEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { authApi } from '../api/auth.js';
import { AuthForm } from '../components/AuthForm.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const notices = {
  expired: 'Oturumunuz sona erdi. Devam etmek için yeniden giriş yapın.',
  signedOut: 'Oturumunuz kapatıldı.',
  registered: 'Öğrenci hesabınız oluşturuldu. E-posta adresiniz ve parolanızla giriş yapabilirsiniz.',
};

export function AuthPage({ mode }) {
  const { session, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const pendingRegistration = useRef(null);
  const registration = mode === 'register';
  const notice = location.state?.registrationComplete ? 'registered' : session.notice;

  useLayoutEffect(() => () => pendingRegistration.current?.abort(), [location.key]);

  async function register(data) {
    const controller = new AbortController();
    pendingRegistration.current = controller;
    try {
      await authApi.register(data, controller.signal);
      if (!controller.signal.aborted) {
        navigate('/login', { replace: true, state: { registrationComplete: true } });
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (pendingRegistration.current === controller) pendingRegistration.current = null;
    }
  }

  return (
    <div className="auth-layout surface">
      <aside className="auth-aside" aria-label="AcademicFlow hakkında">
        <div className="auth-aside-copy">
          <p className="auth-aside-title">Birlikte<br /> derinleşen<br /> <em>araştırmalar.</em></p>
          <p>Tezini, danışman görüşmelerini ve geri bildirimlerini tek yerde takip et.</p>
        </div>
      </aside>

      <section className="auth-content" aria-labelledby="auth-title">
        <div className={registration ? 'auth-inner auth-registration' : 'auth-inner'}>
          {!registration && <span className="auth-emblem" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 10h12v11H6z M9 10V7a3 3 0 0 1 6 0v3" /></svg></span>}
          <h1 id="auth-title">{registration ? 'Öğrenci hesabı oluştur' : 'Giriş yap'}</h1>
          {!registration && <p className="auth-description">Öğrenci veya danışman hesabınızla devam edin.</p>}

          {!registration && notice && (
            <p className={`feedback ${notice === 'expired' ? 'feedback-info' : 'feedback-success'}`} role="status">
              {notices[notice]}
            </p>
          )}
          <AuthForm key={mode} mode={mode} onSubmit={registration ? register : login} />
          <p className="auth-switch">
            {registration ? 'Zaten bir hesabınız var mı?' : 'Öğrenci hesabınız yok mu?'}{' '}
            <Link to={registration ? '/login' : '/register'}>
              {registration ? 'Giriş yapın' : 'Öğrenci kaydı'}
            </Link>
          </p>
          <p className="form-note">Danışman hesaplarını sistem operatörü açar.</p>
        </div>
      </section>
    </div>
  );
}
