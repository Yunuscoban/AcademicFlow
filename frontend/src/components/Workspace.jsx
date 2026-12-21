import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { authErrorMessage } from '../api/auth.js';
import { projectPath, workspaceErrorMessage } from '../api/workspace.js';
import { useAuth } from '../context/AuthContext.jsx';
import { dashboardPath, roleLabels } from '../routes/paths.js';
import { clearFeedbackDrafts, hasFeedbackDrafts } from '../workspace/feedback-drafts.js';
import { formatProjectDate, projectStatuses, projectTypes } from '../workspace/projects.js';

const navigationIcons = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  projects: 'M3 7h7l2 2h9v11H3z M3 7V5h7l2 2h7',
  meetings: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M13 14h3',
  people: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 21v-2a4 4 0 0 0-2-3.5 M17 3.5a4 4 0 0 1 0 7',
};

function WorkspaceNavLink({ icon, to, end, children }) {
  return <NavLink to={to} end={end}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={navigationIcons[icon]} /></svg>
    <span>{children}</span>
  </NavLink>;
}

export function WorkspaceLayout() {
  const { session: { user }, logout } = useAuth();
  const { key } = useLocation();
  const accountMenu = useRef(null);
  const signingOut = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');

  useLayoutEffect(() => {
    const menu = accountMenu.current;
    if (!menu?.open) return;
    const focused = menu.contains(document.activeElement);
    menu.open = false;
    if (focused) menu.querySelector('summary').focus({ preventScroll: true });
  }, [key, user.id]);

  useEffect(() => {
    function onKeyDown(event) {
      const menu = accountMenu.current;
      if (event.key !== 'Escape' || event.defaultPrevented || !menu?.open) return;
      const focused = menu.contains(document.activeElement);
      menu.open = false;
      if (focused) {
        event.preventDefault();
        menu.querySelector('summary').focus({ preventScroll: true });
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  async function signOut() {
    if (signingOut.current) return;
    if (hasFeedbackDrafts(user.id) && !window.confirm('Gönderilmemiş geri bildirim taslaklarınız çıkış yaptığınızda silinecek. Çıkış yapılsın mı?')) return;
    signingOut.current = true;
    setPending(true);
    setFailure('');
    try {
      await logout();
      clearFeedbackDrafts(user.id);
    } catch (error) {
      setFailure(`Çıkış doğrulanamadı. ${authErrorMessage(error)}`);
    } finally {
      signingOut.current = false;
      setPending(false);
    }
  }

  const identity = <><span>{roleLabels[user.role]}</span><strong>{user.fullName}</strong></>;
  const signOutButton = <button type="button" className="workspace-signout" onClick={signOut} disabled={pending}>
    {pending ? 'Çıkış yapılıyor…' : 'Çıkış yap'} <span aria-hidden="true">↗</span>
  </button>;
  return (
    <div className="workspace">
      <aside className="workspace-sidebar">
        <nav className="workspace-nav" aria-label="Panel gezinmesi">
          <WorkspaceNavLink icon="dashboard" end to={dashboardPath(user.role)}>Genel bakış</WorkspaceNavLink>
          <WorkspaceNavLink icon="projects" to="/projects">Projeler</WorkspaceNavLink>
          <WorkspaceNavLink icon="meetings" to="/meetings">Görüşmeler</WorkspaceNavLink>
          {user.role === 'student' ? <WorkspaceNavLink icon="people" to="/advisors">Danışmanlar</WorkspaceNavLink>
            : <WorkspaceNavLink icon="people" to="/students">Öğrenciler</WorkspaceNavLink>}
        </nav>
        <div className="workspace-account-desktop"><div className="workspace-identity">{identity}</div>{signOutButton}</div>
        <details className="workspace-account-mobile" ref={accountMenu} onBlur={(event) => {
          if (event.currentTarget.open && !event.currentTarget.contains(event.relatedTarget)) {
            event.currentTarget.open = false;
          }
        }}>
          <summary>Hesap <span aria-hidden="true">⌄</span></summary>
          <div className="workspace-account-menu"><div className="workspace-identity">{identity}</div>{signOutButton}</div>
        </details>
      </aside>
      <div className="workspace-content">
        {failure && <p className="feedback feedback-error" role="alert">{failure}</p>}
        <Outlet key={user.id} />
      </div>
    </div>
  );
}

export function WorkspaceHeading({ title, children, action }) {
  return <header className="workspace-heading"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</header>;
}

export function WorkspaceState({ error, reload, pending = false, title, children }) {
  if (pending) return <div className="workspace-state" role="status"><span className="status-dot" /> Yükleniyor…</div>;
  if (error) return <div className="workspace-state"><p role="alert">{workspaceErrorMessage(error)}</p>
    {error.status !== 404 && reload && <button type="button" className="button button-secondary" onClick={reload}>Tekrar dene</button>}
  </div>;
  return <div className="workspace-state"><strong>{title}</strong>{children}</div>;
}

export function ProjectEmptyState({ role }) {
  const student = role === 'student';
  return (
    <WorkspaceState title="Henüz proje yok">
      <div className="project-empty-guide">
        <p>{student
          ? 'İlk başvurunuzu oluşturmak için bir danışman seçin ve proje önerinizi gönderin.'
          : 'Bir öğrenci sizi danışman olarak seçip başvurusunu gönderdiğinde proje burada görünür.'}</p>
        {student && <Link className="workspace-link" to="/advisors">Danışmanları incele <span aria-hidden="true">↗</span></Link>}
      </div>
    </WorkspaceState>
  );
}

export function ProjectStatus({ status }) {
  return <span className={`project-status is-${status}`}>{projectStatuses[status]}</span>;
}

export function ProjectProgress({ value }) {
  return <span className="project-progress"><progress max="100" value={value} aria-label="İlerleme" /><span>%{value}</span></span>;
}

export function ProjectTable({ projects, role, listQuery = '' }) {
  const peer = role === 'student' ? 'advisor' : 'student';
  return (
    <table className="project-table" role="table" aria-label="Proje kayıtları">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Proje</th><th scope="col" role="columnheader">Tür</th>
        <th scope="col" role="columnheader">{roleLabels[peer]}</th>
        <th scope="col" role="columnheader">Durum</th><th scope="col" role="columnheader">İlerleme</th>
        <th scope="col" role="columnheader">Oluşturulma</th>
      </tr></thead>
      <tbody role="rowgroup">{projects.map((project) => (
        <tr key={project.id} role="row">
          <td role="cell" className="project-title-cell">
            <Link to={projectPath(project.id)} state={{ listQuery }}>{project.title}</Link>
          </td>
          <td role="cell" className="project-type-cell">{projectTypes[project.type]}</td>
          <td role="cell" className="project-peer-cell">{project[peer].fullName}</td>
          <td role="cell"><ProjectStatus status={project.status} /></td>
          <td role="cell"><ProjectProgress value={project.progress} /></td>
          <td role="cell" className="project-date-cell"><time dateTime={project.createdAt}>{formatProjectDate(project.createdAt)}</time></td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export function NewProjectLink() {
  return <Link to="/projects/new" className="button button-primary workspace-primary"><span aria-hidden="true">+</span> Yeni proje</Link>;
}
