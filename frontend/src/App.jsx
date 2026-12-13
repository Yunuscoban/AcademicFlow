import { useEffect, useRef } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import HealthPanel from './components/HealthPanel.jsx';
import { NotificationBell } from './components/Notifications.jsx';
import { WorkspaceLayout } from './components/Workspace.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { HealthProvider } from './context/HealthContext.jsx';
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

function Home() {
  const { session } = useAuth();
  return (
    <div className="home-layout">
      <section className="intro home-intro" aria-labelledby="home-title">
        <h1 id="home-title">Tez ve proje danışmanlığı</h1>
        <p>Tez ve bitirme projelerinde başvuruları, danışman kararlarını ve ilerlemeyi takip edin.</p>
        <div className="home-actions">
          {session.status === 'authenticated' ? (
            <Link to="/dashboard" className="button button-light">Panelime git</Link>
          ) : (
            <>
              <Link to="/login" className="button button-light">Giriş yap</Link>
              <Link to="/register" className="button button-on-dark">Öğrenci kaydı</Link>
            </>
          )}
        </div>
      </section>

      <HealthProvider>
        <HealthPanel />
      </HealthProvider>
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
  const { pathname } = useLocation();
  const { session } = useAuth();
  const user = session.status === 'authenticated' ? session.user : null;
  const main = useRef(null);
  const previousPath = useRef(pathname);
  const workspace = /^\/(dashboard|projects|advisors|students|meetings|notifications)(?:\/|$)/.test(pathname);

  useEffect(() => {
    if (pathname !== previousPath.current) {
      previousPath.current = pathname;
      main.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [pathname]);

  return (
    <>
      <a className="skip-link" href="#main">İçeriğe geç</a>
      <header className="site-header">
        <div className="site-width site-header-inner">
          <Link to="/" className="brand-link">
            <span aria-hidden="true" className="brand-mark" />
            AcademicFlow
          </Link>
          {(pathname !== '/' || user) && <div className="site-header-actions">
            {pathname !== '/' && <nav aria-label="Ana gezinme">
              <Link to="/" className="header-home">Ana sayfa <span aria-hidden="true">↗</span></Link>
            </nav>}
            {user && <NotificationBell key={`${user.role}:${user.id}`} />}
          </div>}
        </div>
      </header>

      <main id="main" ref={main} tabIndex={-1} className={`site-width site-main${workspace ? ' workspace-main' : ''}`}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
          </Route>
          <Route element={<RequireSession />}>
            <Route path="/dashboard" element={<DashboardRedirect />} />
            <Route element={<WorkspaceLayout />}>
              <Route path="/projects" element={<ProjectListPage />} />
              <Route path="/meetings" element={<MeetingsPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
              <Route path="/projects/:projectId/feedback" element={<ProjectFeedbackPage />} />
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
