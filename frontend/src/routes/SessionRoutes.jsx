import { Navigate, Outlet } from 'react-router';
import { useAuth } from '../context/AuthContext.jsx';
import { authErrorMessage } from '../api/auth.js';
import { dashboardPath } from './paths.js';

function SessionState({ session, retrySession }) {
  if (session.status === 'checking') {
    return (
      <div className="surface session-state" role="status">
        <span className="status-dot" />
        Oturum kontrol ediliyor…
      </div>
    );
  }

  return (
    <section className="surface session-state" aria-labelledby="session-state-title">
      <h1 id="session-state-title">Oturum kontrol edilemedi</h1>
      <p role="alert">{authErrorMessage(session.error)}</p>
      <button type="button" className="button button-primary" onClick={retrySession}>
        Tekrar dene
      </button>
    </section>
  );
}

export function GuestOnly() {
  const { session, retrySession } = useAuth();

  if (session.status === 'authenticated') {
    return <Navigate replace to={dashboardPath(session.user.role)} />;
  }
  if (session.status === 'guest') return <Outlet />;
  return <SessionState session={session} retrySession={retrySession} />;
}

export function RequireSession() {
  const { session, retrySession } = useAuth();

  if (session.status === 'authenticated') return <Outlet />;
  if (session.status === 'guest') return <Navigate replace to="/login" />;
  return <SessionState session={session} retrySession={retrySession} />;
}

export function DashboardRedirect() {
  const { session } = useAuth();
  return <Navigate replace to={dashboardPath(session.user.role)} />;
}

export function RequireRole({ role }) {
  const { session } = useAuth();
  if (session.user.role === role) return <Outlet />;
  return <Navigate replace to={dashboardPath(session.user.role)} />;
}
