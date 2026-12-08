import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { projectPath, workspaceApi, workspaceErrorMessage } from '../api/workspace.js';
import { ProjectStatus, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { projectSubmission } from '../workspace/project-submission.js';
import { positiveId, projectLimits, projectPermissions, projectTypes, validateProjectFields } from '../workspace/projects.js';
import { useWorkspaceMutation, useWorkspaceResource } from '../workspace/useWorkspace.js';

function ProjectForm({ initialProject }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { session: { user } } = useAuth();
  const { run, pending } = useWorkspaceMutation();
  const [submission] = useState(() => projectSubmission(user.id));
  const [draft, setDraft] = useState({});
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [uncertain, setUncertain] = useState(() => !initialProject && submission.hasPending());
  const [notice, setNotice] = useState('');
  const [recheck, setRecheck] = useState(false);
  const fresh = useWorkspaceResource(recheck ? projectPath(initialProject.id) : null);
  const project = fresh.data?.data ?? initialProject;
  const checking = recheck && !fresh.data;
  const permissions = project && projectPermissions('student', project.status);
  const locked = checking || (project && !permissions.edit);
  const canAssign = !project || permissions.assignAdvisor;
  const advisorList = useWorkspaceResource(canAssign && !checking ? '/advisors' : null);
  const advisors = advisorList.data?.data;
  const missingDraftAdvisor = canAssign && draft.advisorId && !advisors?.some(({ id }) => String(id) === draft.advisorId);
  const cancel = project ? projectPath(project.id) : '/projects';

  function submit(event) {
    event.preventDefault();
    if (pending || locked || missingDraftAdvisor) return;
    const form = event.currentTarget;
    const values = project ? draft : Object.fromEntries(new FormData(form));
    const { data, errors: nextErrors } = validateProjectFields(values, canAssign, project);
    setErrors(nextErrors);
    setFailure('');
    setNotice('');
    const invalid = Object.keys(nextErrors)[0];
    if (invalid) return form.elements[invalid].focus();
    if (!Object.keys(data).length) {
      setNotice('Kaydedilecek değişiklik yok.');
      return;
    }

    const key = project ? null : submission.getKey();
    if (!project && !key) {
      setFailure('Tarayıcı depolaması kullanılamıyor. Başvuru gönderilmedi, taslağınız korundu. Depolamaya erişimi açın veya yer açıp tekrar deneyin.');
      return;
    }

    run((signal) => project ? workspaceApi.edit(project.id, data, signal) : workspaceApi.create(data, key, signal),
      ({ data: saved }) => {
        if (!project) submission.clear();
        navigate(projectPath(saved.id), { replace: true,
          state: { ...state, notice: project ? 'Proje güncellendi.' : 'Başvuru oluşturuldu.' } });
      }, (error) => {
        if (project && (error.code === 'INVALID_PROJECT_STATE' || error.status === 404)) {
          setRecheck(true);
          fresh.reload();
        } else if (!project && (error.code === 'NETWORK_ERROR' || error.code === 'UNEXPECTED_RESPONSE' || error.status >= 500)) {
          setUncertain(true);
          setFailure('Başvurunun sonucu doğrulanamadı. Aynı bilgilerle tekrar göndererek sonucu kontrol edin.');
        } else {
          if (error.code === 'PROJECT_SUBMISSION_CONFLICT' || error.code === 'PROJECT_SUBMISSION_GONE') setUncertain(true);
          setFailure(workspaceErrorMessage(error));
        }
      });
  }

  function startSeparateSubmission(event) {
    if (!submission.clear()) {
      setFailure('Önceki işlem anahtarı temizlenemedi. Depolamaya erişimi kontrol edip tekrar deneyin.');
      return;
    }
    event.currentTarget.form.querySelector('button[type="submit"]').focus();
    setUncertain(false);
    setFailure('');
    setNotice('Bir sonraki gönderim ayrı bir başvuru oluşturacak.');
  }

  const field = (name) => ({
    id: `project-${name}`, name, className: 'form-input',
    value: draft[name] ?? project?.[name] ?? '',
    onChange: (event) => {
      const { value, selectedOptions } = event.currentTarget;
      const changed = value === String(project?.[name] ?? '') ? undefined : value;
      const advisorName = name === 'advisorId' ? selectedOptions[0]?.textContent : undefined;
      setDraft((previous) => ({ ...previous, [name]: changed, ...(name === 'advisorId' && { advisorName }) }));
    },
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `project-${name}-error` : undefined,
  });
  const fieldError = (name) => errors[name] && <p className="field-error" id={`project-${name}-error`} role="alert">{errors[name]}</p>;

  if (!project && !advisors) return <WorkspaceState error={advisorList.error} reload={advisorList.reload} pending={!advisorList.error} />;
  if (!project && !advisors.length) return <WorkspaceState title="Atanabilir danışman bulunamadı" />;

  return (
    <form className="project-form" method="post" onSubmit={submit} noValidate aria-busy={pending}>
      {failure && <p role="alert" className="feedback feedback-error">{failure}</p>}
      {notice && <p role="status" className="feedback feedback-info">{notice}</p>}
      {uncertain && !failure && !notice && <p className="feedback feedback-info">
        Önceki başvurunun sonucu doğrulanmadı. Proje listenizi kontrol edin veya aynı bilgileri yeniden gönderin.
      </p>}
      {uncertain && <div className="workspace-actions">
        <Link to="/projects" className="button button-secondary">Projelerimi kontrol et</Link>
        <button type="button" className="button button-secondary" onClick={startSeparateSubmission} disabled={pending}>Ayrı bir başvuru başlat</button>
      </div>}
      {checking && <WorkspaceState error={fresh.error} reload={fresh.reload} pending={!fresh.error} />}
      {fresh.data && <div className="feedback feedback-info project-form-update" role="status">
        <p>Projenin durumu değişti. Taslağınız korundu.</p>
        <p>Güncel durum <ProjectStatus status={project.status} /> · {project.advisor.fullName}</p>
        {project.decisionNote && <p>{project.decisionNote}</p>}
        {permissions.resubmit && <p>Danışman seçimi ve yeniden gönderme işlemleri proje detayından ayrıca onaylanır.</p>}
        {!canAssign && draft.advisorId && <p>Taslakta seçilen danışman: {draft.advisorName}.</p>}
        {locked && <p>Bu proje düzenlemeye açık değil. Taslak metnini buradan kopyalayabilirsiniz.</p>}
      </div>}
      <fieldset disabled={pending}>
        <div className="form-field"><label htmlFor="project-title">Proje başlığı</label>
          <input {...field('title')} type="text" readOnly={!!locked} required />{fieldError('title')}
        </div>
        <div className="project-form-pair">
          <div className="form-field"><label htmlFor="project-type">Proje türü</label>
            <select {...field('type')} disabled={!!locked} required><option value="">Tür seçin</option>
              {Object.entries(projectTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>{fieldError('type')}
          </div>
          {canAssign && advisors?.length > 0 && <div className="form-field"><label htmlFor="project-advisorId">Danışman</label>
            <select {...field('advisorId')} disabled={!!locked} required><option value="">Danışman seçin</option>
              {advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
            </select>{fieldError('advisorId')}
          </div>}
        </div>
        {canAssign && !checking && !advisors && <WorkspaceState error={advisorList.error} reload={advisorList.reload} pending={!advisorList.error} />}
        {missingDraftAdvisor && advisors && <p className="field-error" role="alert">Taslakta seçilen danışman artık listede yok. Başka bir danışman seçin.</p>}
        <div className="form-field"><label htmlFor="project-description">Açıklama</label>
          <textarea {...field('description')} rows="8" readOnly={!!locked} required
            aria-describedby={errors.description ? 'project-description-error' : 'project-description-hint'} />
          {fieldError('description') || <p className="field-hint" id="project-description-hint">Amaç ve kapsamı en fazla {projectLimits.description.toLocaleString('tr-TR')} karakterle açıklayın.</p>}
        </div>
      </fieldset>
      <div className="workspace-actions">{!locked && <button type="submit" className="button button-primary" disabled={pending || !!missingDraftAdvisor}>
        {pending ? 'Kaydediliyor…' : project ? 'Değişiklikleri kaydet' : 'Başvuruyu gönder'}</button>}
        <Link to={cancel} state={state} className="button button-secondary">{locked || fresh.data ? 'Proje detayına dön' : 'Vazgeç'}</Link>
      </div>
    </form>
  );
}

export function ProjectFormPage({ edit = false }) {
  const { projectId } = useParams();
  const project = useWorkspaceResource(edit && positiveId(projectId) ? projectPath(projectId) : null);
  const record = project.data?.data;
  let content;
  if (edit && !positiveId(projectId)) content = <WorkspaceState title="Geçersiz proje adresi" />;
  else if (edit && !record) content = <WorkspaceState error={project.error} reload={project.reload} pending={!project.error} />;
  else if (edit && !projectPermissions('student', record.status).edit) content = <WorkspaceState title="Bu proje düzenlemeye açık değil" />;
  else content = <ProjectForm key={record?.id ?? 'new'} initialProject={record} />;

  return (
    <>
      <WorkspaceHeading title={edit ? 'Projeyi düzenle' : 'Yeni proje'}>
        {edit ? 'Başvurunuzun bilgilerini güncelleyin.' : 'Tez veya bitirme projeniz için danışmanınıza başvurun.'}
      </WorkspaceHeading>
      {content}
      <Link to="/projects" className="workspace-link workspace-back">← Projelere dön</Link>
    </>
  );
}
