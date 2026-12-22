import { useEffect, useRef } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { NotificationBell } from './components/Notifications.jsx';
import { WorkspaceLayout } from './components/Workspace.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { DirectoryPage } from './pages/DirectoryPage.jsx';
import { MeetingRequestPage } from './pages/MeetingRequestPage.jsx';
import { MeetingsPage } from './pages/MeetingsPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';
import { ProjectDetailPage } from './pages/ProjectDetailPage.jsx';
import { ProjectFeedbackPage } from './pages/ProjectFeedbackPage.jsx';
import { ProjectFormPage } from './pages/ProjectFormPage.jsx';
import { ProjectListPage } from './pages/ProjectListPage.jsx';
import { DashboardRedirect, GuestOnly, RequireRole, RequireSession } from './routes/SessionRoutes.jsx';
import { dashboardPath, roleLabels } from './routes/paths.js';

function Home() {
  return (
    <div className="home-layout">
      <section className="intro home-intro" aria-labelledby="home-title">
        <h1 id="home-title">Tez ve proje danışmanlığı</h1>
        <p>Tez ve bitirme projelerinde başvuruları, danışman kararlarını ve ilerlemeyi takip edin.</p>
        <div className="home-actions">
          <Link to="/login" className="button button-light">Giriş yap <span aria-hidden="true">→</span></Link>
          <Link to="/register" className="button button-on-dark">Öğrenci kaydı</Link>
        </div>
      </section>

    </div>
  );
}

function NotFound() {
  return (
    <section className="surface session-state">
      <h1>Sayfa bulunamadı</h1>
      <Link className="button button-secondary" to="/">Ana sayfaya dön</Link>
    </section>
  );
}

export default function App() {
  const { pathname, state, key } = useLocation();
  const notificationVisit = state?.fromNotification ? key : undefined;
  const { session } = useAuth();
  const user = session.status === 'authenticated' ? session.user : null;
  const main = useRef(null);
  const previousPath = useRef(pathname);
  const workspace = /^\/(dashboard|projects|advisors|students|meetings|notifications)(?:\/|$)/.test(pathname);
  const home = user ? dashboardPath(user.role) : '/';
  const working = Boolean(workspace && user);

  useEffect(() => {
    if (pathname !== previousPath.current || notificationVisit) {
      previousPath.current = pathname;
      main.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [pathname, notificationVisit]);

  return (
    <>
      <a className="skip-link" href="#main">İçeriğe geç</a>
      <header className={working ? 'site-header workspace-header' : 'site-header'}>
        <div className="site-width site-header-inner">
          <Link to={home} className="brand-link">
            <span aria-hidden="true" className="brand-mark"><i /></span>
            <span>AcademicFlow</span>
          </Link>
          {working && <span className="toolbar-label">{roleLabels[user.role]} çalışma alanı</span>}
          {(pathname !== '/' || user) && <div className="site-header-actions">
            {!working && pathname !== '/' && <nav aria-label="Ana gezinme">
              <Link to={home} className="header-home">Ana sayfa <span aria-hidden="true">↗</span></Link>
            </nav>}
            {user && <NotificationBell key={`${user.role}:${user.id}`} />}
          </div>}
        </div>
      </header>

      <main id="main" ref={main} tabIndex={-1} className={`site-width site-main${working ? ' workspace-main' : ''}${pathname === '/' ? ' welcome-main' : ''}${['/login', '/register'].includes(pathname) ? ' auth-main' : ''}`}>
        <Routes>
          <Route element={<GuestOnly />}>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
          </Route>
          <Route element={<RequireSession />}>
            <Route path="/dashboard" element={<DashboardRedirect />} />
            <Route element={<WorkspaceLayout />}>
              <Route path="/projects" element={<ProjectListPage />} />
              <Route path="/meetings" element={<MeetingsPage notificationVisit={notificationVisit} />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/projects/:projectId" element={<ProjectDetailPage key={notificationVisit} />} />
              <Route path="/projects/:projectId/feedback" element={<ProjectFeedbackPage key={notificationVisit} />} />
              <Route element={<RequireRole role="student" />}>
                <Route path="/dashboard/student" element={<DashboardPage />} />
                <Route path="/advisors" element={<DirectoryPage />} />
                <Route path="/projects/new" element={<ProjectFormPage key="create" />} />
                <Route path="/meetings/new" element={<MeetingRequestPage />} />
                <Route path="/projects/:projectId/edit" element={<ProjectFormPage key="edit" edit />} />
              </Route>
              <Route element={<RequireRole role="advisor" />}>
                <Route path="/dashboard/advisor" element={<DashboardPage />} />
                <Route path="/students" element={<DirectoryPage students />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
