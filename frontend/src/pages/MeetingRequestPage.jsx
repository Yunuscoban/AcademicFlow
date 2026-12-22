import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { loadProjectChoices, meetingsApi } from '../api/meetings.js';
import { workspaceErrorMessage } from '../api/workspace.js';
import { WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { meetingSubmission } from '../workspace/meeting-submission.js';
import { istanbulDay, meetingErrorMessage, meetingFilters, meetingQuery, readMeetingDraft, restoredFields } from '../workspace/meetings.js';
import { useWorkspaceMutation, useWorkspaceResource } from '../workspace/useWorkspace.js';

const definitiveFailure = new Set(['VALIDATION_ERROR', 'MEETING_TIME_CONFLICT', 'MEETING_START_PASSED', 'INVALID_PROJECT_STATE', 'PROJECT_NOT_FOUND']);
const storageError = 'Tarayıcı depolaması kullanılamıyor. Talep gönderilmedi, taslağınız korundu.';

export function MeetingRequestPage() {
  const { session: { user } } = useAuth();
  const [params] = useSearchParams();
  const { projectId } = meetingFilters(params);
  const navigate = useNavigate();
  const [submissions] = useState(() => meetingSubmission(user.id));
  const [saved, setSaved] = useState(() => submissions.read());
  const [fields, setFields] = useState(() => restoredFields(saved, projectId));
  const [recovered, setRecovered] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [success, setSuccess] = useState('');
  const [confirmed, setConfirmed] = useState(null);
  const { pending, run } = useWorkspaceMutation();
  const { data, error, reload } = useWorkspaceResource('/projects', loadProjectChoices);
  const projects = data?.filter((project) => project.status === 'active');
  const shown = saved ? restoredFields(saved, projectId) : fields;
  const eligible = projects?.some(({ id }) => String(id) === shown.projectId);

  const recover = useCallback(() => {
    if (saved || pending) return false;
    const previous = submissions.read();
    if (!previous) return false;
    setSaved(previous);
    setRecovered(true);
    setErrors({});
    setNotice('');
    setSuccess('');
    return true;
  }, [saved, pending, submissions]);

  useEffect(() => {
    window.addEventListener('focus', recover);
    return () => window.removeEventListener('focus', recover);
  }, [recover]);

  function update(event) {
    const { name, value } = event.target;
    setFields((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '' }));
    setNotice('');
    setSuccess('');
  }

  function finish(meeting) {
    if (recovered) {
      setSaved(null);
      setRecovered(false);
      setConfirmed(null);
      setNotice('');
      setSuccess('Önceki görüşme talebi doğrulandı. Taslağınız korundu.');
      return;
    }
    navigate(`/meetings${meetingQuery({ projectId: projectId ? meeting.projectId : '', week: istanbulDay(meeting.startsAt) })}`, {
      state: { notice: 'Görüşme talebi kaydedildi.' }, replace: true,
    });
  }

  function submit(event) {
    event.preventDefault();
    if (pending) return;
    if (confirmed) {
      if (submissions.clear(saved.key)) finish(confirmed);
      return;
    }
    // Recovery changes the visible form first. Only a subsequent explicit submit can send that request.
    if (recover()) return;
    const draft = readMeetingDraft(fields);
    if (!saved) {
      if (!eligible && !draft.errors.projectId) draft.errors.projectId = 'Etkin bir proje seçin.';
      const firstError = Object.keys(draft.errors)[0];
      setErrors(draft.errors);
      setNotice('');
      if (firstError) {
        event.currentTarget.elements.namedItem(firstError)?.focus();
        return;
      }
    }
    const prepared = submissions.prepare(saved?.projectId ?? Number(fields.projectId), saved?.body ?? draft.body, saved?.key);
    if (!prepared) {
      setNotice(storageError);
      return;
    }
    setSaved(prepared);
    setNotice('');
    setSuccess('');
    run((signal) => meetingsApi.create(prepared.projectId, prepared.body, prepared.key, signal), ({ data: meeting }) => {
      if (submissions.clear(prepared.key)) finish(meeting);
      else setConfirmed(meeting);
    }, (failure) => {
      if (definitiveFailure.has(failure.code) && submissions.clear(prepared.key)) {
        setSaved(null);
        setRecovered(false);
        if (!recovered && failure.code === 'MEETING_START_PASSED') {
          setErrors({ startsAt: 'Başlangıç saati geçti. İleri bir tarih ve saat seçin.' });
          return;
        }
      }
      if (failure.code === 'INVALID_PROJECT_STATE' || failure.code === 'PROJECT_NOT_FOUND') reload();
      setNotice(meetingErrorMessage(failure, workspaceErrorMessage));
    });
  }

  const input = (name) => ({
    className: 'form-input', id: `meeting-${name}`, name, value: shown[name], onChange: update,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `meeting-error-${name}` : undefined,
  });
  const fieldError = (name) => errors[name] && <p className="field-error" id={`meeting-error-${name}`} role="alert">{errors[name]}</p>;
  const unavailable = !saved && !projects?.length;
  const hasDraft = Boolean(fields.startsAt || fields.endsAt || fields.requestNote);
  return (
    <>
      <Link to={`/meetings${meetingQuery({ projectId })}`} className="workspace-link workspace-back">← Görüşmelere dön</Link>
      <WorkspaceHeading title="Görüşme talep et">Tarih ve saatleri İstanbul saatine göre girin.</WorkspaceHeading>
      {success && <p className="feedback feedback-success" role="status">{success}</p>}
      {error && <WorkspaceState error={error} reload={reload} />}
      {!data && !error && <WorkspaceState pending />}
      {projects?.length === 0 && !saved && <WorkspaceState title="Etkin proje bulunamadı"><Link to="/projects" className="workspace-link">Projelerime git</Link></WorkspaceState>}
      {(!unavailable || hasDraft) && (
        <form className="project-form meeting-request" method="post" onSubmit={submit} noValidate aria-busy={pending}>
          {saved && !pending && !confirmed && <p className="feedback feedback-info" role="status">{recovered
            ? 'Önceki talep kurtarıldı. Durumunu doğrulamak için aynı talebi tekrar gönderin. Taslağınız korundu.'
            : 'Bu talebin sonucu henüz doğrulanmadı. Durumu öğrenmek için aynı talebi tekrar gönderin.'}</p>}
          {confirmed && <p className="feedback feedback-success" role="status">Görüşme kaydedildi. Tarayıcıdaki tekrar gönderim kaydını temizlemek için tekrar deneyin.</p>}
          {notice && <p className="feedback feedback-error" role="alert">{notice}</p>}
          <fieldset disabled={pending || Boolean(saved) || unavailable}>
            <div className="form-field"><label htmlFor="meeting-projectId">Proje</label>
              <select {...input('projectId')} value={eligible || saved ? shown.projectId : ''}>
                <option value="">Etkin proje seçin</option>
                {projects?.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
                {saved && !eligible && <option value={saved.projectId}>Önceki talebin projesi</option>}
              </select>{fieldError('projectId')}
            </div>
            <div className="project-form-pair">
              <div className="form-field"><label htmlFor="meeting-startsAt">Başlangıç</label>
                <input {...input('startsAt')} type="datetime-local" />{fieldError('startsAt')}</div>
              <div className="form-field"><label htmlFor="meeting-endsAt">Bitiş</label>
                <input {...input('endsAt')} type="datetime-local" />{fieldError('endsAt')}</div>
            </div>
            <div className="form-field"><label htmlFor="meeting-requestNote">Görüşme notu (isteğe bağlı)</label>
              <textarea {...input('requestNote')} rows="4" />{fieldError('requestNote')}
            </div>
          </fieldset>
          <div className="workspace-actions">
            <button className="button button-primary" type="submit" disabled={pending || unavailable}>
              {pending ? 'Gönderiliyor…' : confirmed ? 'Tarayıcı kaydını temizle' : saved ? 'Aynı talebi tekrar gönder' : 'Talebi gönder'}
            </button>
            <Link className="button button-secondary" to={`/meetings${meetingQuery({ projectId })}`}>{saved ? 'Listeye dön' : 'Vazgeç'}</Link>
          </div>
        </form>
      )}
    </>
  );
}
