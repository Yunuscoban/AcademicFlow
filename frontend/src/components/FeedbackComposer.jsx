import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sendFeedback } from '../api/feedback.js';
import { workspaceErrorMessage } from '../api/workspace.js';
import { feedbackByteLength, feedbackByteLimit, feedbackSubmission, validateFeedback } from '../workspace/feedback.js';
import { readFeedbackDraft, writeFeedbackDraft } from '../workspace/feedback-drafts.js';
import { useWorkspaceMutation } from '../workspace/useWorkspace.js';

const number = new Intl.NumberFormat('tr-TR');
const definitiveFailure = new Set(['VALIDATION_ERROR', 'INVALID_JSON', 'INVALID_PROJECT_STATE', 'PROJECT_NOT_FOUND', 'FEEDBACK_REQUEST_CONFLICT']);
const storageError = 'Tarayıcı depolaması kullanılamıyor. Geri bildirim gönderilmedi. Taslağınız uygulama içinde açık sekmede korunuyor.';

export function FeedbackComposer({ userId, projectId, project, loading, onSendStart, onSaved, onProjectRefresh }) {
  const [submissions] = useState(() => feedbackSubmission(userId, projectId));
  const [initial] = useState(() => submissions.inspect());
  const [saved, setSaved] = useState(initial.record);
  const [storageUnavailable, setStorageUnavailable] = useState(initial.unavailable);
  const [draft, setDraft] = useState(() => readFeedbackDraft(userId, projectId));
  const [preview, setPreview] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState(null);
  const { run, pending } = useWorkspaceMutation();
  const heading = useRef(null);
  const textarea = useRef(null);
  const submitButton = useRef(null);
  const returnToEditor = useRef(false);
  const canWrite = project?.status === 'active';
  const canStart = canWrite && !loading;
  const shownBody = saved?.body.body ?? draft;
  const bytes = feedbackByteLength(shownBody);

  const setSubmitButton = useCallback((node) => {
    if (!node && submitButton.current === document.activeElement) heading.current?.focus();
    submitButton.current = node;
  }, []);

  useLayoutEffect(() => {
    if (!preview && !saved && returnToEditor.current) {
      returnToEditor.current = false;
      textarea.current?.focus();
    }
  }, [preview, saved]);

  const checkStorage = useCallback((verify = false) => {
    const { record, unavailable } = submissions.inspect();
    if (verify) {
      const writable = !unavailable && submissions.verifyStorage(shownBody);
      setStorageUnavailable(!writable);
      setNotice(writable ? { text: 'Tarayıcı depolamasına yazma ve okuma doğrulandı.', info: true }
        : { text: 'Depolamaya yazma ve okuma doğrulanamadı. Erişimi veya boş alanı kontrol edin.' });
    } else if (unavailable) setStorageUnavailable(true);
    if (!saved && record) {
      setSaved(record);
      if (!verify) setNotice(null);
      setFieldError('');
      return true;
    }
    return false;
  }, [saved, shownBody, submissions]);

  useEffect(() => {
    const recover = () => { if (!pending) checkStorage(); };
    window.addEventListener('focus', recover);
    return () => window.removeEventListener('focus', recover);
  }, [pending, checkStorage]);

  function keepDraft(body) {
    writeFeedbackDraft(userId, projectId, body);
    setDraft(body);
  }

  function update(event) {
    keepDraft(event.target.value);
    setFieldError('');
    setNotice(null);
  }

  function clearSaved() {
    if (submissions.clear(saved.key)) {
      setSaved(null);
      setConfirmed(false);
      setNotice(null);
    } else setNotice({ text: 'Gönderim kaydı tarayıcıdan temizlenemedi. Depolama erişimini kontrol edin.' });
  }

  function submit(event) {
    event.preventDefault();
    if (pending) return;
    if (confirmed) return clearSaved();
    if (checkStorage()) return;
    if (!saved && !canStart) return;

    if (!saved && !preview) {
      const invalid = validateFeedback(draft, bytes);
      setFieldError(invalid);
      if (invalid) return textarea.current?.focus();
      setPreview(true);
      return;
    }

    onSendStart();
    const prepared = submissions.prepare(projectId, saved?.body ?? { body: draft }, saved?.key);
    if (!prepared) {
      setStorageUnavailable(true);
      setNotice({ text: storageError });
      return;
    }

    setSaved(prepared);
    if (draft === prepared.body.body) keepDraft('');
    setStorageUnavailable(false);
    setNotice(null);
    run((signal) => sendFeedback(projectId, prepared.body, prepared.key, signal), (entry) => {
      if (submissions.clear(prepared.key)) {
        setSaved(null);
      } else setConfirmed(true);
      setPreview(false);
      onSaved(entry);
    }, (error) => {
      if (definitiveFailure.has(error.code) && submissions.clear(prepared.key)) {
        setSaved(null);
        keepDraft(readFeedbackDraft(userId, projectId) || prepared.body.body);
        setPreview(false);
      }
      if (error.code === 'INVALID_PROJECT_STATE' || error.status === 404 || !error.status || error.status >= 500) onProjectRefresh();
      const text = error.code === 'FEEDBACK_REQUEST_CONFLICT'
        ? 'Bu anahtar farklı bir geri bildirimle kullanılmış. Metniniz taslakta korundu.'
        : workspaceErrorMessage(error);
      setNotice({ text });
    });
  }

  if (!project && !draft && !saved) return null;
  const readOnly = !canWrite && !saved;
  const reviewing = Boolean(saved || preview);
  const actionLabel = pending ? 'Gönderiliyor…' : confirmed ? 'Gönderim kaydını temizle' : saved
    ? 'Aynı geri bildirimi tekrar gönder' : preview ? 'Geri bildirimi gönder' : 'Önizle';

  return (
    <section className="workspace-section feedback-composer" aria-labelledby="feedback-compose-title">
      <h2 id="feedback-compose-title" ref={heading} tabIndex={-1}>{canWrite ? 'Geri bildirim yaz' : saved ? 'Gönderimi doğrula' : 'Yazma durumu'}</h2>
      {project?.status === 'completed' && <p className="feedback-context">Proje tamamlandı. Geçmişi okumaya devam edebilirsiniz.</p>}
      {project && !['active', 'completed'].includes(project.status) && <p className="feedback-context">Yeni geri bildirim etkin projelere yazılabilir.</p>}
      {saved && !pending && !confirmed && <p className="feedback feedback-info" role="status">
        Önceki gönderimin sonucu henüz doğrulanmadı. Aynı metni yeniden gönderebilirsiniz.
      </p>}
      {confirmed && <p className="feedback feedback-info" role="status">Geri bildirim kaydedildi. Yeni bir not için tarayıcıdaki gönderim kaydını temizleyin.</p>}
      {notice && <p className={`feedback ${notice.info ? 'feedback-info' : 'feedback-error'}`} role={notice.info ? 'status' : 'alert'}>{notice.text}</p>}
      {storageUnavailable && <button type="button" className="workspace-link feedback-storage" aria-disabled={pending}
        onClick={() => {
          if (pending) return;
          heading.current?.focus();
          checkStorage(true);
        }}>Depolamayı tekrar kontrol et</button>}
      {(!readOnly || draft) && (
        <form method="post" onSubmit={submit} aria-busy={pending} noValidate>
          {reviewing ? <section className="feedback-preview" aria-labelledby="feedback-preview-title">
            <h3 id="feedback-preview-title">{saved ? 'Bekleyen gönderim' : 'Önizleme'}</h3>
            <p className="feedback-body" dir="auto">{shownBody}</p>
          </section> : <div className="form-field">
            <label htmlFor="feedback-draft">{readOnly ? 'Korunan taslak' : 'Geri bildirim metni'}</label>
            <textarea className="form-input" id="feedback-draft" ref={textarea} name="body" value={draft} rows="7"
              readOnly={readOnly} onChange={update} aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? 'feedback-length feedback-draft-error' : 'feedback-length'} />
            {fieldError && <p className="field-error" id="feedback-draft-error" role="alert">{fieldError}</p>}
          </div>}
          <p id="feedback-length" className={`feedback-length${bytes > feedbackByteLimit ? ' feedback-length-error' : ''}`}>
            {number.format(bytes)} / 65.535 bayt
            {bytes > feedbackByteLimit ? ' · Sınır aşıldı' : !reviewing && !readOnly ? ' · Emojiler birden fazla bayt kullanabilir.' : ''}
          </p>
          {!readOnly && <div className="workspace-actions">
            <button type="submit" ref={setSubmitButton} className="button button-primary" aria-disabled={pending || (!saved && !canStart)}>{actionLabel}</button>
            {preview && !saved && <button type="button" className="button button-secondary" onClick={() => {
              returnToEditor.current = true;
              setPreview(false);
            }}>Metne dön</button>}
          </div>}
        </form>
      )}
    </section>
  );
}
