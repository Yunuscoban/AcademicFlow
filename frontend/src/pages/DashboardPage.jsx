import { useRef, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { authErrorMessage } from '../api/auth.js';
import { useAuth } from '../context/AuthContext.jsx';
import { dashboardPath, roleLabels } from '../routes/paths.js';

const workspaceText = {
  student: {
    intro: 'Teziniz veya bitirme projeniz için öğrenci çalışma alanınız.',
    empty: 'Proje yönetimi ve görüşme talebi özellikleri açıldığında bu alandan erişebileceksiniz.',
  },
  advisor: {
    intro: 'Danışmanlık çalışmalarınız için kişisel çalışma alanınız.',
    empty: 'Öğrenci projeleri ve görüşme talepleri bu özellikler açıldığında burada görünecek.',
  },
};

export function DashboardPage() {
  const { session, logout } = useAuth();
  const { user } = session;
  const isSigningOut = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const role = roleLabels[user.role];
  const copy = workspaceText[user.role];

  async function signOut() {
    if (isSigningOut.current) return;
    isSigningOut.current = true;
    setPending(true);
    setFailure('');
    try {
      await logout();
    } catch (error) {
      setFailure(`Çıkış doğrulanamadı. ${authErrorMessage(error)}`);
    } finally {
      isSigningOut.current = false;
      setPending(false);
    }
  }

  return (
    <div className="dashboard-layout">
      <nav aria-label="Panel gezinmesi" className="dashboard-nav surface">
        <div className="dashboard-nav-links">
          <NavLink to={dashboardPath(user.role)} end>Genel bakış</NavLink>
          <Link to="/">Ana sayfa ve sistem durumu</Link>
        </div>
        <button type="button" className="button button-secondary"
          onClick={signOut} disabled={pending} aria-busy={pending}>
          {pending ? 'Çıkış yapılıyor…' : 'Çıkış yap'}
        </button>
      </nav>

      <div className="dashboard-content">
        <section className="dashboard-intro" aria-labelledby="dashboard-title">
          <p className="eyebrow">{role} paneli</p>
          <h1 id="dashboard-title">Merhaba, {user.fullName}</h1>
          <p>{copy.intro}</p>
        </section>

        {failure && <p className="feedback feedback-error" role="alert">{failure}</p>}

        <div className="dashboard-cards">
          <section className="surface dashboard-card" aria-labelledby="work-title">
            <h2 id="work-title">Projeler ve görüşmeler</h2>
            <p>{copy.empty}</p>
          </section>
          <section className="surface dashboard-card" aria-labelledby="account-title">
            <h2 id="account-title">Hesap bilgileri</h2>
            <dl className="account-details">
              <div><dt>Rol</dt><dd>{role}</dd></div>
              <div><dt>E-posta adresi</dt><dd>{user.email}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
