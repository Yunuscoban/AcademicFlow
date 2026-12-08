import { Link } from 'react-router';
import { NewProjectLink, ProjectEmptyState, ProjectTable, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { roleLabels } from '../routes/paths.js';
import { projectQuery } from '../workspace/projects.js';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

export function DashboardPage() {
  const { session: { user } } = useAuth();
  const student = user.role === 'student';
  const { data, error, reload } = useWorkspaceResource('/projects?pageSize=5');
  const queueStatus = student ? 'rejected' : 'pending';
  const queueLink = `/projects${projectQuery({ status: queueStatus })}`;
  const queue = useWorkspaceResource(data?.meta.total > 0 ? `/projects${projectQuery({ status: queueStatus, pageSize: 1 })}` : null);
  const queueTotal = queue.data?.meta.total;

  return (
    <>
      <WorkspaceHeading title={`Merhaba, ${user.fullName}`} action={student && <NewProjectLink />}>
        {student ? 'Tez ve bitirme projeleriniz.' : 'Danışmanlığınıza atanan başvurular ve projeler.'}
      </WorkspaceHeading>
      {data?.meta.total > 0 && (
        <section className="overview-queue" aria-labelledby="overview-queue-title">
          <h2 id="overview-queue-title">Başvuru takibi</h2>
          {queue.error ? (
            <div className="overview-queue-message"><p role="alert">Başvuru durumu alınamadı.</p>
              <button className="workspace-link" type="button" onClick={queue.reload}>Tekrar dene</button></div>
          ) : queueTotal === undefined ? <p role="status">Başvuru durumu yükleniyor…</p>
            : queueTotal > 0 ? (
              <Link className="workspace-link" to={queueLink}>
                {student ? `Yeniden gönderilebilecek ${queueTotal} başvuru` : `İncelenecek ${queueTotal} başvuru`} <span aria-hidden="true">↗</span>
              </Link>
            ) : <p>{student ? 'Yeniden gönderilecek başvuru yok.' : 'İncelenecek başvuru yok.'}</p>}
        </section>
      )}
      <section className="workspace-section" aria-labelledby="recent-projects">
        <div className="workspace-section-heading">
          <h2 id="recent-projects">Son projeler</h2>
          {data?.meta.total > 0 && <Link className="workspace-link" to="/projects">Tüm projeler ({data.meta.total}) <span aria-hidden="true">↗</span></Link>}
        </div>
        {!data ? <WorkspaceState error={error} reload={reload} pending={!error} />
          : data.data.length ? <ProjectTable projects={data.data} role={user.role} />
            : <ProjectEmptyState role={user.role} />}
      </section>
      <section className="workspace-section workspace-account" aria-labelledby="account-title">
        <h2 id="account-title">Hesap bilgileri</h2>
        <dl>
          <div><dt>Rol</dt><dd>{roleLabels[user.role]}</dd></div>
          <div><dt>E-posta</dt><dd>{user.email}</dd></div>
        </dl>
      </section>
    </>
  );
}
