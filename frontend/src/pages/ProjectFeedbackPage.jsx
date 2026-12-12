import { useCallback, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { feedbackPath, readFeedbackPage } from '../api/feedback.js';
import { projectPath } from '../api/workspace.js';
import { FeedbackComposer } from '../components/FeedbackComposer.jsx';
import { ProjectStatus, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { feedbackPageSize, formatFeedbackDate, formatFeedbackTime } from '../workspace/feedback.js';
import { positiveId } from '../workspace/projects.js';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

function FeedbackJournal({ entries, advisor, savedId }) {
  return <ol className="feedback-journal">
    {entries.map((entry) => (
      <li key={entry.id} className="feedback-journal-entry" id={`feedback-entry-${entry.id}`} data-saved={entry.id === savedId}>
        <article aria-labelledby={`feedback-author-${entry.id}`}>
          <time className="feedback-date" dateTime={entry.createdAt}>
            <span>{formatFeedbackDate(entry.createdAt)}</span>
            <span>{formatFeedbackTime(entry.createdAt)}</span>
          </time>
          <div className="feedback-entry-content">
            <h3 id={`feedback-author-${entry.id}`}>{entry.advisorId === advisor.id ? advisor.fullName : 'Danışman'}</h3>
            <p className="feedback-body" dir="auto">{entry.body}</p>
          </div>
        </article>
      </li>
    ))}
  </ol>;
}

function ProjectFeedback({ id }) {
  const { session: { user } } = useAuth();
  const { state } = useLocation();
  const details = useWorkspaceResource(id ? projectPath(id) : null);
  const project = details.data?.data ?? details.previousData?.data;
  const [view, setView] = useState({ page: 1 });
  const [savedId, setSavedId] = useState(null);
  const load = useCallback((path, signal) => readFeedbackPage(path, view, signal), [view]);
  const history = useWorkspaceResource(id ? feedbackPath(id) : null, load);
  const resultsTitle = useRef(null);
  const meta = history.data?.meta;
  const lastPage = Math.max(1, Math.ceil((meta?.total ?? history.previousData?.meta.total ?? 0) / feedbackPageSize));
  const currentPage = meta?.page ?? view.page;

  function goTo(page) {
    if (!meta || page < 1 || page > lastPage || page === currentPage) return;
    resultsTitle.current.focus();
    setView({ page });
  }

  function onSaved(entry) {
    setSavedId(entry.id);
    setView({ page: 1, entryId: entry.id });
    details.reload();
  }

  return <>
    <Link to={id ? projectPath(id) : '/projects'} state={{ listQuery: state?.listQuery }} className="workspace-link workspace-back">
      {id ? '← Proje detayına dön' : '← Projelere dön'}
    </Link>
    <WorkspaceHeading title="Geri bildirim günlüğü" action={project && <ProjectStatus status={project.status} />}>{project?.title}</WorkspaceHeading>
    {!id ? <WorkspaceState title="Geçersiz proje adresi" /> : <>
      {!project && <WorkspaceState error={details.error} reload={details.reload} pending={!details.error} />}
      <div className={`feedback-layout${user.role === 'advisor' ? ' feedback-layout-advisor' : ''}`}>
        {user.role === 'advisor' && <FeedbackComposer userId={user.id} projectId={id} project={project}
          loading={!details.data} onSendStart={() => setSavedId(null)} onSaved={onSaved} onProjectRefresh={details.reload} />}
        {project && (
          <section className="workspace-section feedback-history" aria-labelledby="feedback-history-title">
            <div className="feedback-history-heading">
              <h2 id="feedback-history-title" ref={resultsTitle} tabIndex={-1}>Geri bildirim geçmişi</h2>
              <p>{project.advisor.fullName} · Danışman</p>
              {meta && <span className="feedback-total" role="status">{meta.total} geri bildirim</span>}
            </div>
            {savedId && <p className="feedback feedback-success" role="status">Geri bildirim kaydedildi.</p>}
            {!history.data ? <WorkspaceState error={history.error} pending={!history.error}
              reload={() => { resultsTitle.current.focus(); history.reload(); }} />
              : history.data.data.length ? <FeedbackJournal entries={history.data.data} advisor={project.advisor} savedId={savedId} />
                : <WorkspaceState title={meta.total ? 'Bu sayfada kayıt yok' : 'Henüz geri bildirim yok'}>
                  {!meta.total && <p>Danışman bir geri bildirim yazdığında burada görünür.</p>}
                </WorkspaceState>}
            {(lastPage > 1 || currentPage > 1) && <nav className="project-pagination feedback-pagination" aria-label="Geri bildirim sayfaları">
              <span>Sayfa {currentPage} / {lastPage}</span>
              <div>
                <button type="button" className="button button-secondary" aria-disabled={!meta || currentPage <= 1}
                  onClick={() => goTo(Math.min(currentPage - 1, lastPage))}>Önceki</button>
                <button type="button" className="button button-secondary" aria-disabled={!meta || currentPage >= lastPage}
                  onClick={() => goTo(currentPage + 1)}>Sonraki</button>
              </div>
            </nav>}
          </section>
        )}
      </div>
    </>}
  </>;
}

export function ProjectFeedbackPage() {
  const { projectId } = useParams();
  return <ProjectFeedback key={projectId} id={positiveId(projectId) ? Number(projectId) : null} />;
}
