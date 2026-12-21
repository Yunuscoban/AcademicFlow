import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { projectPath } from '../api/workspace.js';
import { NewProjectLink, ProjectEmptyState, ProjectProgress, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { formatFeedbackDate } from '../workspace/feedback.js';
import { istanbulDay, meetingDate, meetingQuery, timeRange } from '../workspace/meetings.js';
import { projectQuery } from '../workspace/projects.js';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

const projectList = (status) => `/projects${projectQuery({ status })}`;
const meetingList = (status, projectId) => `/meetings${meetingQuery({ status, projectId, view: 'list' })}`;
const belongsTo = (result, user) => result?.data?.viewer?.id === user.id && result.data.viewer.role === user.role;
const meetingDay = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric' });
const meetingMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'short' });

function ProjectTotals({ totals, student }) {
  const counts = [
    ['Toplam proje', 'total'], ['Etkin', 'active'], ['Onay bekleyen', 'pending'], ['Tamamlanan', 'completed'],
    [student ? 'Yeniden gönderilebilir' : 'Reddedilen', 'rejected'],
  ];
  if (!student) counts.push(['Atanmış öğrenci', 'students']);
  return <dl className="dashboard-totals" aria-label="Proje özeti">
    {counts.map(([label, key]) => <div key={key}>
      <dt>{label}</dt>
      <dd>{student && key !== 'total' && totals[key] > 0
        ? <Link to={projectList(key)} aria-label={`${label} (${totals[key]})`}>{totals[key]}</Link>
        : totals[key]}</dd>
    </div>)}
  </dl>;
}

function ProjectQueue({ projects, student }) {
  const status = student ? 'rejected' : 'pending';
  const total = projects?.totals[status];
  return <section className="workspace-section dashboard-queue" aria-labelledby="dashboard-queue-title">
    <h2 id="dashboard-queue-title">{student ? 'Sonraki adımlar' : 'Karar bekleyen başvurular'}</h2>
    {!projects ? <p>Başvuru bilgileri alınamadı.</p> : <>
      {total ? <>
        <Link className="workspace-link dashboard-link" to={projectList(status)}>
          {student ? `Yeniden gönderilebilecek ${total} başvuru` : `İncelenecek ${total} başvuru`}
        </Link>
        <ul className="dashboard-rows">{projects.queue.map((project) => <li key={project.id}>
          <Link className="dashboard-title-link" to={projectPath(project.id)}>{project.title}</Link>
          <span>{project.participant}</span>
        </li>)}</ul>
      </> : <p>{student ? 'Yeniden gönderilecek başvuru yok.' : 'İncelenecek başvuru yok.'}</p>}
      {student && projects.totals.pending > 0 && <Link className="workspace-link dashboard-link" to={projectList('pending')}>
        Danışman onayı bekleyen {projects.totals.pending} başvuru
      </Link>}
    </>}
  </section>;
}

function MeetingRows({ entries, pending = false }) {
  return <ol className="dashboard-rows dashboard-dated">{entries.map((entry) => {
    const target = pending ? meetingList('pending', entry.projectId)
      : `/meetings${meetingQuery({ status: 'approved', projectId: entry.projectId, week: istanbulDay(entry.startsAt) })}`;
    return <li key={entry.id}>
      {!pending && <span className="dashboard-date-tile" aria-hidden="true">
        <strong>{meetingDay.format(new Date(entry.startsAt))}</strong>{meetingMonth.format(new Date(entry.startsAt))}
      </span>}
      <div><Link className="dashboard-title-link" to={target}>{entry.title}</Link></div>
      <time dateTime={entry.startsAt}>{meetingDate(entry.startsAt)} · {timeRange(entry)}</time>
    </li>;
  })}</ol>;
}

function Agenda({ meetings, student }) {
  return <section className="workspace-section dashboard-section dashboard-agenda" aria-labelledby="dashboard-agenda-title">
    <div className="dashboard-section-heading"><h2 id="dashboard-agenda-title">Görüşme ajandası</h2>
      <Link className="workspace-link dashboard-link" to="/meetings">Ajandayı aç</Link></div>
    {!meetings ? <p>Görüşme bilgileri alınamadı.</p> : <>
      <h3>Yaklaşan onaylı görüşmeler</h3>
      {meetings.upcoming.length ? <MeetingRows entries={meetings.upcoming} /> : <p>Yaklaşan onaylı görüşme yok.</p>}
      <h3>Bekleyen talepler</h3>
      {meetings.pendingTotal ? <>
        <Link className="workspace-link dashboard-link" to={meetingList('pending')}>
          {meetings.pendingTotal} {student ? 'onay bekleyen talep' : 'incelenecek görüşme talebi'}
        </Link>
        <MeetingRows entries={meetings.pending} pending />
      </> : <p>Bekleyen görüşme talebi yok.</p>}
    </>}
  </section>;
}

function ActiveProjects({ projects, student }) {
  const [lead] = student ? projects?.active ?? [] : [];
  const remaining = lead ? projects.active.slice(1) : projects?.active ?? [];
  return <section className="workspace-section dashboard-section dashboard-active" aria-labelledby="dashboard-active-title">
    {lead && <div className="dashboard-feature" data-long={lead.title.length > 78}>
      <div>
        <p className="dashboard-feature-label">Etkin proje</p>
        <h2><Link to={projectPath(lead.id)}>{lead.title}</Link></h2>
        <p>{lead.participant}</p>
        <Link className="button button-light" to={projectPath(lead.id)}>Projeyi aç <span aria-hidden="true">→</span></Link>
      </div>
      <div className="dashboard-ring" style={{ '--project-progress': `${lead.progress}%` }}>
        <progress className="sr-only" aria-label="İlerleme" max="100" value={lead.progress} />
        <div aria-hidden="true"><strong>%{lead.progress}</strong><span>İlerleme</span></div>
      </div>
    </div>}
    <div className="dashboard-section-heading">
      <h2 id="dashboard-active-title" className={lead && !remaining.length ? 'sr-only' : undefined}>Etkin projelerde ilerleme</h2>
      {projects && <Link className="workspace-link dashboard-link" to="/projects">Tüm projeler ({projects.totals.total})</Link>}</div>
    {!projects ? <p>İlerleme bilgileri alınamadı.</p> : projects.active.length ? <>
      {remaining.length > 0 && <ul className="dashboard-rows dashboard-progress">{remaining.map((project) => <li key={project.id}>
        <div><Link className="dashboard-title-link" to={projectPath(project.id)}>{project.title}</Link>
          <span>{project.participant}</span></div>
        <ProjectProgress value={project.progress} />
      </li>)}</ul>}
      {projects.totals.active > projects.active.length &&
        <Link className="workspace-link dashboard-link" to={projectList('active')}>Tüm etkin projeleri aç</Link>}
    </> : <p>Etkin proje yok.</p>}
  </section>;
}

function RecentFeedback({ entries, student }) {
  return <section className="workspace-section dashboard-section dashboard-feedback" aria-labelledby="dashboard-feedback-title">
    <div className="dashboard-section-heading"><h2 id="dashboard-feedback-title">
      {student ? 'Son danışman notları' : 'Son yazdığınız notlar'}
    </h2></div>
    {!entries ? <p>Geri bildirim bilgileri alınamadı.</p> : entries.length ? <ol className="dashboard-rows dashboard-notes">
      {entries.map((entry) => <li key={entry.id}>
        <Link className="dashboard-title-link" to={`${projectPath(entry.projectId)}/feedback`}>{entry.title}</Link>
        <div><span>{entry.author} · </span><time dateTime={entry.createdAt}>{formatFeedbackDate(entry.createdAt)}</time></div>
        <p dir="auto">{entry.excerpt}{Boolean(entry.truncated) && '…'}</p>
      </li>)}
    </ol> : <p>Henüz geri bildirim yok.</p>}
  </section>;
}

export function DashboardPage() {
  const { session: { user }, verifyingSession, refreshSession } = useAuth();
  const student = user.role === 'student';
  const { data, previousData, error, reload } = useWorkspaceResource('/dashboard');
  const response = data ?? previousData;
  const identityMismatch = Boolean(data && !belongsTo(data, user));
  const summary = !verifyingSession && !identityMismatch && belongsTo(response, user) ? response.data : null;
  const status = useRef(null);
  const partial = summary && (!summary.projects || !summary.meetings || !summary.feedback);
  const empty = summary?.projects?.totals.total === 0;
  const agenda = <Agenda meetings={summary?.meetings} student={student} />;
  const active = <ActiveProjects projects={summary?.projects} student={student} />;

  useEffect(() => {
    if (identityMismatch) refreshSession();
  }, [identityMismatch, data, refreshSession]);

  function retry() {
    status.current.focus();
    reload();
    if (identityMismatch) refreshSession();
  }

  return <>
    <WorkspaceHeading title={`Merhaba, ${user.fullName}`} action={student && <NewProjectLink />}>
      {student ? 'Proje ve görüşme takibi' : 'Başvurular ve danışmanlık takibi'}
    </WorkspaceHeading>
    <div className="dashboard-status" role="group" tabIndex={-1} ref={status} aria-label="Genel bakış durumu">
      {verifyingSession ? <p role="status">Oturum kontrol ediliyor…</p> : identityMismatch ? <div className="dashboard-warning">
        <p role="alert">Genel bakışın oturum bilgisi doğrulanamadı.</p>
        <button type="button" className="workspace-link dashboard-link" onClick={retry}>Tekrar dene</button>
      </div> : !summary && <WorkspaceState error={error} reload={retry} pending={!error} />}
      {summary && (error || partial) && <div className="dashboard-warning">
        <p role="alert">{error ? 'Genel bakış yenilenemedi. Son alınan bilgiler gösteriliyor.' : 'Bazı bilgiler yüklenemedi.'}</p>
        <button type="button" className="workspace-link dashboard-link" onClick={retry}>Tekrar dene</button>
      </div>}
      {summary && !data && !error && <p role="status">Genel bakış yenileniyor…</p>}
    </div>
    {summary && <>
      {!student && summary.projects && <ProjectTotals totals={summary.projects.totals} student={student} />}
      <div className={`dashboard-layout ${student ? 'student-dashboard' : 'advisor-dashboard'}`}>
        <div className="dashboard-column">
          {empty && <section className="dashboard-empty"><ProjectEmptyState role={user.role} /></section>}
          {student && active}
          {!empty && <ProjectQueue projects={summary.projects} student={student} />}
          {!student && agenda}
        </div>
        <div className="dashboard-column">
          {student ? agenda : active}
          <RecentFeedback entries={summary.feedback} student={student} />
        </div>
      </div>
      {student && summary.projects && <ProjectTotals totals={summary.projects.totals} student />}
      {!student && <Link className="workspace-link dashboard-link dashboard-directory" to="/students">Öğrenci listesini aç</Link>}
    </>}
  </>;
}
