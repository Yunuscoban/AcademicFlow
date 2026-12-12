import { useRef, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { authErrorMessage } from '../api/auth.js';
import { projectPath, workspaceErrorMessage } from '../api/workspace.js';
import { useAuth } from '../context/AuthContext.jsx';
import { dashboardPath, roleLabels } from '../routes/paths.js';
import { clearFeedbackDrafts, hasFeedbackDrafts } from '../workspace/feedback-drafts.js';
import { formatProjectDate, projectStatuses, projectTypes } from '../workspace/projects.js';

export function WorkspaceLayout() {
  const { session: { user }, logout } = useAuth();
  const signingOut = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');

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

  return (
    <div className="workspace">
      <aside className="workspace-sidebar">
        <div className="workspace-identity"><span>{roleLabels[user.role]}</span><strong>{user.fullName}</strong></div>
        <nav className="workspace-nav" aria-label="Panel gezinmesi">
          <NavLink end to={dashboardPath(user.role)}>Genel bakış</NavLink>
          <NavLink to="/projects">Projeler</NavLink>
          <NavLink to="/meetings">Görüşmeler</NavLink>
          {user.role === 'student' ? <NavLink to="/advisors">Danışmanlar</NavLink> : <NavLink to="/students">Öğrenciler</NavLink>}
        </nav>
        <button type="button" className="workspace-signout" onClick={signOut} disabled={pending}>
          {pending ? 'Çıkış yapılıyor…' : 'Çıkış yap'} <span aria-hidden="true">↗</span>
        </button>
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
        <th scope="col" role="columnheader">Proje</th><th scope="col" role="columnheader">{roleLabels[peer]}</th>
        <th scope="col" role="columnheader">Durum</th><th scope="col" role="columnheader">İlerleme</th>
        <th scope="col" role="columnheader">Oluşturulma</th>
      </tr></thead>
      <tbody role="rowgroup">{projects.map((project) => (
        <tr key={project.id} role="row">
          <td role="cell" className="project-title-cell"><Link to={projectPath(project.id)} state={{ listQuery }}>{project.title}</Link>
            <span>{projectTypes[project.type]}</span></td>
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
