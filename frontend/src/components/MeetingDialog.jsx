import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { meetingsApi, reloadMeeting } from '../api/meetings.js';
import { projectPath, workspaceErrorMessage } from '../api/workspace.js';
import { fitsMeetingBody, meetingActions, meetingDate, meetingErrorMessage, meetingStatuses, timeRange, validMeetingNote } from '../workspace/meetings.js';
import { useWorkspaceMutation } from '../workspace/useWorkspace.js';

const actions = {
  approve: { label: 'Görüşmeyi onayla', notice: 'Görüşme onaylandı.', description: 'Saat aralığı öğrenci ve danışmanın takviminde ayrılacak.' },
  reject: { label: 'Talebi reddet', notice: 'Talep reddedildi.', field: 'Ret gerekçesi', danger: true },
  cancel: { label: 'Görüşmeyi iptal et', notice: 'Görüşme iptal edildi.', description: 'İptal edilen görüşme geçmişte görünmeye devam eder.', danger: true },
  complete: { label: 'Görüşmeyi tamamla', notice: 'Görüşme sonucu kaydedildi.', field: 'Görüşme sonucu' },
};

export function MeetingStatus({ status }) {
  return <span className={`meeting-status is-${status}`}>{meetingStatuses[status]}</span>;
}

function needsRefresh(error) {
  return !error.status || error.status >= 500 || [404, 409].includes(error.status) || error.code === 'UNEXPECTED_RESPONSE';
}

export function MeetingDialog({ selected, role, conflict, onClose, onUpdate }) {
  const modal = useRef(null);
  const heading = useRef(null);
  const details = useRef(null);
  const confirm = useRef(null);
  const [meeting, setMeeting] = useState(selected);
  const [action, setAction] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [, refreshActions] = useState(0);
  const { pending, run } = useWorkspaceMutation();
  const allowed = meeting ? meetingActions(role, meeting) : [];
  const completionDeadline = role === 'advisor' && meeting?.status === 'approved' && !allowed.includes('complete')
    ? Date.parse(meeting.endsAt) + 1 : null;
  const info = actions[action];
  const field = action === 'cancel' && role === 'advisor' ? 'İptal gerekçesi' : info?.field;

  useLayoutEffect(() => {
    const element = modal.current;
    element.showModal();
    heading.current.focus();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    if (action) details.current.focus();
  }, [action]);

  useLayoutEffect(() => {
    if (!message || pending || modal.current.contains(document.activeElement)) return;
    const button = confirm.current;
    (button && !button.disabled ? button : heading.current).focus();
  }, [message, pending]);

  useEffect(() => {
    if (!Number.isFinite(completionDeadline)) return;
    let timer;
    function schedule() {
      const remaining = completionDeadline - Date.now();
      if (remaining <= 0) refreshActions((revision) => revision + 1);
      else timer = setTimeout(schedule, Math.min(remaining, 2147483647));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [completionDeadline]);

  function select(next) {
    setAction(next);
    setText('');
    setMessage('');
    setFieldError('');
    if (!next) heading.current.focus();
  }

  function refresh() {
    run((signal) => reloadMeeting(selected, signal), (current) => reconcile(current), () => {
      setMessage('Güncel görüşme bilgisi alınamadı. Tekrar kontrol edin.');
    });
  }

  function reconcile(current, context = '') {
    if (action && (!current || !meetingActions(role, current).includes(action))) heading.current.focus();
    setMeeting(current);
    setBlocked(!current);
    setMessage(context + (current ? `Sunucudaki güncel durum: ${meetingStatuses[current.status]}.` : 'Görüşme artık erişilebilen kayıtlar arasında bulunmuyor.'));
    onUpdate();
  }

  function submit(event) {
    event.preventDefault();
    if (!action || blocked || pending || !allowed.includes(action)) return;
    const note = text.trim();
    const body = { action, ...(field ? { [action === 'complete' ? 'outcome' : 'decisionNote']: note } : {}) };
    if (field && (!validMeetingNote(note) || !fitsMeetingBody(body))) {
      setFieldError(note ? 'Daha kısa ve okunabilir bir metin girin.' : `${field} alanını doldurun.`);
      event.currentTarget.elements.namedItem('note')?.focus();
      return;
    }
    setFieldError('');
    setMessage('');

    run(async (signal) => {
      try {
        return { updated: (await meetingsApi.changeStatus(meeting.id, body, signal)).data };
      } catch (error) {
        if (signal.aborted || !needsRefresh(error)) throw error;
        try {
          return { error, current: await reloadMeeting(meeting, signal) };
        } catch {
          return { error, lookupFailed: true };
        }
      }
    }, ({ updated, error, current, lookupFailed }) => {
      if (updated) {
        onUpdate(info.notice);
        onClose(true);
        return;
      }
      const context = (error.status === 409 ? meetingErrorMessage(error, workspaceErrorMessage) : 'İşlemin sonucu doğrulanamadı.') + ' ';
      if (lookupFailed) {
        heading.current.focus();
        setBlocked(true);
        setMessage(context + 'Güncel görüşme bilgisi alınamadı.');
      } else reconcile(current, context);
    }, (error) => setMessage(meetingErrorMessage(error, workspaceErrorMessage)));
  }

  return (
    <dialog ref={modal} className="workspace-dialog meeting-dialog" aria-labelledby="meeting-dialog-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <form method="post" onSubmit={submit} noValidate aria-busy={pending}>
        <h2 id="meeting-dialog-title" ref={heading} tabIndex={-1}>{selected.project.title}</h2>
        <p className="meeting-dialog-time"><time dateTime={selected.startsAt}>{meetingDate(selected.startsAt)}</time> · {timeRange(selected)}</p>
        {meeting && <div><MeetingStatus status={meeting.status} /></div>}
        {conflict && meeting?.status === 'pending' && <p className="feedback feedback-info">Bu aralık takviminizdeki onaylı bir görüşmeyle çakışıyor.</p>}
        {message && <p className="feedback feedback-info" role="alert">{message}</p>}
        {meeting && !action && (
          <>
            <dl className="meeting-notes">
              {meeting.requestNote && <div><dt>Talep notu</dt><dd>{meeting.requestNote}</dd></div>}
              {meeting.decisionNote && <div><dt>{meeting.status === 'rejected' ? 'Ret gerekçesi' : 'İptal gerekçesi'}</dt><dd>{meeting.decisionNote}</dd></div>}
              {meeting.outcome && <div><dt>Görüşme sonucu</dt><dd>{meeting.outcome}</dd></div>}
            </dl>
            <Link className="workspace-link" to={projectPath(meeting.projectId)}>Projeyi aç <span aria-hidden="true">↗</span></Link>
            {allowed.length > 0 && <div className="workspace-actions meeting-command-list">
              {allowed.map((name) => <button key={name} type="button" className={`button ${name === 'approve' ? 'button-primary' : 'button-secondary'}`}
                disabled={blocked || pending} onClick={() => select(name)}>{actions[name].label}</button>)}
            </div>}
          </>
        )}
        {action && <section className="meeting-confirmation" aria-labelledby="meeting-command-title">
          <h3 id="meeting-command-title" ref={details} tabIndex={-1}>{info.label}</h3>
          {info.description && <p>{info.description}</p>}
          {field && <div className="form-field">
            <label htmlFor="meeting-command-note">{field}</label>
            <textarea id="meeting-command-note" name="note" className="form-input" value={text} rows="4" disabled={pending}
              onChange={(event) => { setText(event.target.value); setFieldError(''); }} aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? 'meeting-command-error' : undefined} />
            {fieldError && <p id="meeting-command-error" className="field-error" role="alert">{fieldError}</p>}
          </div>}
        </section>}
        <div className="workspace-actions">
          {blocked && <button className="button button-secondary" type="button" onClick={refresh} disabled={pending}>Güncel durumu kontrol et</button>}
          {action && <button className="button button-secondary" type="button" onClick={() => select('')} disabled={pending}>Ayrıntılara dön</button>}
          {(!action || !allowed.includes(action) || blocked) && <button className="button button-secondary" type="button" onClick={() => onClose()} disabled={pending}>Kapat</button>}
          {action && allowed.includes(action) && !blocked && <button ref={confirm} className={`button ${info.danger ? 'workspace-danger' : 'button-primary'}`} type="submit" disabled={pending}>
            {pending ? 'İşleniyor…' : 'İşlemi onayla'}
          </button>}
        </div>
      </form>
    </dialog>
  );
}
