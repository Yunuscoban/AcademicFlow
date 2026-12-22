import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { projectPath, workspaceApi, workspaceErrorMessage } from '../api/workspace.js';
import { feedbackPath } from '../api/feedback.js';
import { ProjectProgress, ProjectStatus, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { meetingQuery } from '../workspace/meetings.js';
import { actionPayload, formatProjectDate, positiveId, projectPermissions, projectTypes } from '../workspace/projects.js';
import { useWorkspaceMutation, useWorkspaceResource } from '../workspace/useWorkspace.js';

const actions = {
  approve: { label: 'Başvuruyu onayla', field: 'Karar notu (isteğe bağlı)', notice: 'Başvuru onaylandı.' },
  reject: { label: 'Başvuruyu reddet', field: 'Ret gerekçesi', notice: 'Başvuru reddedildi.', danger: true },
  resubmit: { label: 'Yeniden gönder', field: 'Danışman', notice: 'Başvuru yeniden gönderildi.' },
  update_progress: { label: 'İlerlemeyi güncelle', field: 'İlerleme yüzdesi', notice: 'İlerleme güncellendi.' },
  complete: { label: 'Projeyi tamamla', description: 'Proje tamamlandı olarak işaretlenir ve ilerleme %100 olur.', notice: 'Proje tamamlandı.' },
  delete: { label: 'Projeyi sil', description: 'Bu proje kalıcı olarak silinecek.', danger: true },
};

function ActionDialog({ action, project, onConfirm, onClose, pending, failure }) {
  const dialog = useRef(null);
  const meetingsLink = useRef(null);
  const [error, setError] = useState('');
  const info = actions[action];
  const advisors = useWorkspaceResource(action === 'resubmit' ? '/advisors' : null);
  const openMeetings = failure?.code === 'PROJECT_HAS_OPEN_MEETINGS';
  const canSubmit = !openMeetings && (action !== 'resubmit' || !!advisors.data?.data.length);

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    if (openMeetings && !dialog.current.contains(document.activeElement)) meetingsLink.current.focus();
  }, [openMeetings]);

  function submit(event) {
    event.preventDefault();
    if (pending || !canSubmit) return;
    const value = new FormData(event.currentTarget).get('value') ?? '';
    const { error: invalid, data } = actionPayload(action, value, project);
    setError(invalid ?? '');
    if (invalid) return event.currentTarget.elements.value?.focus();
    onConfirm(data);
  }

  const input = { id: 'action-value', className: 'form-input', name: 'value',
    'aria-invalid': error ? true : undefined, 'aria-describedby': error ? 'action-error' : undefined };
  return (
    <dialog ref={dialog} className="workspace-dialog" aria-labelledby="action-title"
      aria-describedby={info.description ? 'action-description' : undefined} onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <form method="post" onSubmit={submit} noValidate aria-busy={pending}>
        <h2 id="action-title">{info.label}</h2>
        {info.description && <p id="action-description">{info.description}</p>}
        {failure && <p className="feedback feedback-error" role="alert">{workspaceErrorMessage(failure)}</p>}
        {info.field && <div className="form-field"><label htmlFor="action-value">{info.field}</label>
          {action === 'resubmit' ? !advisors.data ? <WorkspaceState error={advisors.error} reload={advisors.reload} pending={!advisors.error} />
            : <select {...input} disabled={pending || !canSubmit} defaultValue={project.advisorId}>
              {!canSubmit && <option value="">Atanabilir danışman yok</option>}
              {advisors.data.data.map(({ id, fullName }) => <option key={id} value={id}>{fullName}</option>)}
            </select> : action === 'update_progress'
              ? <input {...input} type="text" inputMode="numeric" defaultValue={project.progress} disabled={pending} />
              : <textarea {...input} rows="4" disabled={pending} />}
          {error && <p className="field-error" id="action-error" role="alert">{error}</p>}
        </div>}
        <div className="workspace-actions">
          <button type="button" className="button button-secondary" onClick={onClose} disabled={pending} autoFocus>Vazgeç</button>
          {openMeetings ? <Link ref={meetingsLink} className="button button-primary" to={projectMeetings(project.id)}>Görüşmeleri aç</Link>
            : <button type="submit" className={`button ${info.danger ? 'workspace-danger' : 'button-primary'}`} disabled={pending || !canSubmit}>
            {pending ? 'İşleniyor…' : info.label}
          </button>}
        </div>
      </form>
    </dialog>
  );
}

const projectMeetings = (projectId) => `/meetings${meetingQuery({ projectId, view: 'list' })}`;

function ProjectDetail({ id }) {
  const { session: { user } } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const list = `/projects${location.state?.listQuery ?? ''}`;
  const { data, error, reload } = useWorkspaceResource(positiveId(id) ? projectPath(id) : null);
  const { run, pending } = useWorkspaceMutation();
  const [dialog, setDialog] = useState(null);
  const [message, setMessage] = useState(null);
  const notice = useRef(null);
  const project = data?.data;
  const permissions = projectPermissions(user.role, project?.status);

  useLayoutEffect(() => {
    if (message) notice.current?.focus();
  }, [message]);

  function confirm(body) {
    const action = dialog.action;
    run((signal) => {
      if (action === 'delete') return workspaceApi.remove(id, signal);
      if (action === 'resubmit') return workspaceApi.edit(id, body, signal);
      return workspaceApi.track(id, body, signal);
    }, () => {
      setDialog(null);
      if (action === 'delete') navigate(list, { replace: true, state: { notice: 'Proje silindi.' } });
      else {
        setMessage({ text: actions[action].notice });
        reload();
      }
    }, (failure) => {
      if (['PROJECT_REVISION_CONFLICT', 'INVALID_PROJECT_STATE'].includes(failure.code)) {
        setDialog(null);
        setMessage({ conflict: true, text: failure.code === 'PROJECT_REVISION_CONFLICT'
          ? 'Başvuru siz incelerken değişti. Güncel ayrıntıları inceleyip yeniden karar verin.'
          : workspaceErrorMessage(failure) });
        reload();
      } else setDialog({ action, failure });
    });
  }

  const action = (name, className = 'button-secondary') => <button type="button" className={`button ${className}`}
    onClick={() => { setDialog({ action: name }); setMessage(null); }}>{actions[name].label}</button>;
  const currentNotice = message?.text ?? location.state?.notice;
  return (
    <>
      <Link to={list} className="workspace-link workspace-back">← Projelere dön</Link>
      {project ? <header className="project-banner">
        <div className="project-banner-label"><span>{projectTypes[project.type]}</span></div>
        <h1>{project.title}</h1>
        <p>Danışman · {project.advisor.fullName}</p>
        <div className="project-banner-progress"><span>İlerleme</span><ProjectProgress value={project.progress} /></div>
      </header> : <WorkspaceHeading title="Proje detayı" />}
      {currentNotice && <p ref={notice} tabIndex={-1} className={`feedback ${message?.conflict ? 'feedback-info' : 'feedback-success'}`}
        role={message?.conflict ? 'alert' : 'status'}>{currentNotice}</p>}
      {!positiveId(id) ? <WorkspaceState title="Geçersiz proje adresi" /> : !project ? <WorkspaceState error={error} reload={reload} pending={!error} /> : (
        <div className="project-detail">
          <aside className="project-inspector" aria-labelledby="project-status-title">
            <div className="project-inspector-heading">
              <h2 id="project-status-title">Proje takibi</h2>
              <ProjectStatus status={project.status} />
            </div>
            <dl>
              <div><dt>Öğrenci</dt><dd>{project.student.fullName}</dd></div>
              <div><dt>Danışman</dt><dd>{project.advisor.fullName}</dd></div>
              <div><dt>Başvuru tarihi</dt><dd><time dateTime={project.createdAt}>{formatProjectDate(project.createdAt)}</time></dd></div>
              {user.role === 'advisor' && <div><dt>Başvuru revizyonu</dt><dd>{project.revision}</dd></div>}
            </dl>
            {(permissions.edit || permissions.decision || permissions.tracking) && <div className="project-inspector-actions">
              {permissions.resubmit && action('resubmit', 'button-primary')}
              {permissions.edit && <Link className="button button-secondary" to={`${projectPath(id)}/edit`} state={{ listQuery: location.state?.listQuery }}>Projeyi düzenle</Link>}
              {permissions.edit && action('delete', 'workspace-text-danger')}
              {permissions.decision && <>{action('approve', 'button-primary')}{action('reject')}</>}
              {permissions.tracking && <>{action('update_progress', 'button-primary')}{action('complete')}</>}
            </div>}
          </aside>
          <div className="project-document">
            <nav className="project-links" aria-label="Projeyle ilgili işlemler">
              <Link className="workspace-link" to={feedbackPath(id)} state={{ listQuery: location.state?.listQuery }}>
                Geri bildirim günlüğünü aç <span aria-hidden="true">↗</span>
              </Link>
              <Link className="workspace-link" to={projectMeetings(id)}>Projenin görüşmelerini aç <span aria-hidden="true">↗</span></Link>
              {user.role === 'student' && project.status === 'active' && <Link className="workspace-link" to={`/meetings/new${meetingQuery({ projectId: id })}`}>Görüşme talep et <span aria-hidden="true">↗</span></Link>}
            </nav>
            {project.decisionNote && <section className="workspace-section"><h2>{project.status === 'rejected' ? 'Ret gerekçesi' : 'Danışman notu'}</h2>
              <p className="project-text">{project.decisionNote}</p></section>}
            <section className="workspace-section"><h2>Araştırma özeti</h2><p className="project-text">{project.description}</p></section>
          </div>
          {dialog && <ActionDialog key={dialog.action} action={dialog.action} project={project} onConfirm={confirm}
            onClose={() => setDialog(null)} pending={pending} failure={dialog.failure} />}
        </div>
      )}
    </>
  );
}

export function ProjectDetailPage() {
  const { projectId } = useParams();
  return <ProjectDetail key={projectId} id={projectId} />;
}
