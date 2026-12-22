import { useLocation, useSearchParams, Link } from 'react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import { loadMeetingWeek, loadProjectChoices } from '../api/meetings.js';
import { MeetingDialog, MeetingStatus } from '../components/MeetingDialog.jsx';
import { WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  dayLabel, hasVisibleConflict, istanbulDay, meetingDate, meetingFilters, meetingQuery,
  meetingStatuses, monday, shiftDay, timeRange, weekdayLabel, weekLabel,
} from '../workspace/meetings.js';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

function MeetingEntry({ meeting, records, onOpen, dated }) {
  const past = Date.parse(meeting.endsAt) < Date.now();
  const conflict = hasVisibleConflict(meeting, records);
  return (
    <li className={`agenda-entry is-${meeting.status}`}>
      <button type="button" className="agenda-entry-button" data-meeting-id={meeting.id}
        onClick={() => onOpen(meeting, conflict)}>
        <time dateTime={meeting.startsAt}>{dated && <span>{meetingDate(meeting.startsAt)}</span>}{timeRange(meeting)}</time>
        <strong>{meeting.project.title}</strong>
        <MeetingStatus status={meeting.status} />
        {past && ['pending', 'approved'].includes(meeting.status) && <span className="agenda-entry-note">Zamanı geçti</span>}
        {conflict && <span className="agenda-entry-note">Takvim çakışması</span>}
      </button>
    </li>
  );
}

function Calendar({ week, records, filters, today, onOpen }) {
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(week, index));
  const groups = new Map(days.map((day) => [day, []]));
  for (const entry of records) {
    if ((!filters.projectId || String(entry.projectId) === filters.projectId) && (!filters.status || entry.status === filters.status)) {
      groups.get(istanbulDay(entry.startsAt)).push(entry);
    }
  }

  return (
    <div className="agenda-week">
      {days.map((day) => {
        const items = groups.get(day);
        return <section className="agenda-day" key={day} aria-labelledby={`agenda-${day}`} data-has-items={!!items.length}>
          <h3 id={`agenda-${day}`} className="agenda-day-label" data-today={day === today}>
            <span>{weekdayLabel(day)}</span><time dateTime={day}>{dayLabel(day)}</time>
            {day === today && <span className="agenda-today-label">Bugün</span>}
          </h3>
          {items.length ? <ol className="agenda-day-items">{items.map((meeting) => <MeetingEntry
            key={meeting.id} meeting={meeting} records={records} onOpen={onOpen} />)}</ol>
            : <p className="agenda-empty-day">Plan yok</p>}
        </section>;
      })}
      {[...groups.values()].every((items) => !items.length) && <p className="agenda-week-empty">Bu hafta için eşleşen görüşme yok.</p>}
    </div>
  );
}

export function MeetingsPage({ notificationVisit }) {
  const { session: { user } } = useAuth();
  const student = user.role === 'student';
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const filters = meetingFilters(params);
  const weekly = filters.view === 'week';
  const today = istanbulDay();
  const title = useRef(null);
  const agenda = useRef(null);
  const returnFocus = useRef(null);
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState(state?.notice ?? '');
  const projects = useWorkspaceResource('/projects', loadProjectChoices);
  const week = useWorkspaceResource(weekly ? filters.week : null, loadMeetingWeek);
  // Refresh the rows on a notification visit without remounting the filter controls.
  const list = useWorkspaceResource(weekly ? null : '/meetings' + meetingQuery({
    projectId: filters.projectId, status: filters.status, page: filters.page,
  }), undefined, notificationVisit);
  const current = weekly ? week : list;
  const lastPage = Math.max(1, Math.ceil((list.data?.meta.total ?? 0) / (list.data?.meta.pageSize ?? 10)));

  useLayoutEffect(() => {
    const request = returnFocus.current;
    if (selected || !request) return;
    if (request.waiting && document.activeElement !== title.current) {
      returnFocus.current = null;
      return;
    }

    if (request.id && current.data === undefined && !current.error) {
      if (!request.waiting) title.current.focus();
      request.waiting = true;
      return;
    }

    returnFocus.current = null;
    const target = request.id && agenda.current.querySelector(`[data-meeting-id="${request.id}"]`);
    (target || title.current).focus();
  }, [selected, current.data, current.error]);

  function change(next, focus = false) {
    returnFocus.current = null;
    if (focus) title.current.focus();
    setNotice('');
    setParams(meetingQuery({ ...filters, ...next }).slice(1));
  }

  function onOpen(meeting, conflict) {
    returnFocus.current = null;
    setNotice('');
    setSelected({ meeting, conflict });
  }

  function close(updated = false) {
    returnFocus.current = { id: updated ? null : selected.meeting.id, waiting: false };
    setSelected(null);
  }

  return (
    <>
      <WorkspaceHeading title="Görüşmeler" action={student && <Link className="button button-primary workspace-primary"
        to={`/meetings/new${meetingQuery({ projectId: filters.projectId })}`}><span aria-hidden="true">+</span> Görüşme talep et</Link>}>
        Danışmanlık takvimi · İstanbul saati
      </WorkspaceHeading>
      {notice && <p className="feedback feedback-success" role="status">{notice}</p>}
      <div className="agenda-controls">
        <div className="agenda-views" role="group" aria-label="Görüşme görünümü">
          <button type="button" aria-pressed={weekly} onClick={() => change({ view: 'week', page: 1 })}>Haftalık ajanda</button>
          <button type="button" aria-pressed={!weekly} onClick={() => change({ view: 'list', page: 1 })}>Tüm kayıtlar</button>
        </div>
        <div className="agenda-filters">
          <div className="form-field">
            <label htmlFor="agenda-project">Proje</label>
            <select id="agenda-project" className="form-input" value={filters.projectId}
              onChange={(event) => change({ projectId: event.target.value, page: 1 })}>
              <option value="">Tüm projeler</option>
              {projects.data?.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
              {filters.projectId && !projects.data?.some(({ id }) => String(id) === filters.projectId) &&
                <option value={filters.projectId}>Seçili proje</option>}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="agenda-status">Durum</label>
            <select id="agenda-status" className="form-input" value={filters.status}
              onChange={(event) => change({ status: event.target.value, page: 1 })}>
              <option value="">Tüm durumlar</option>
              {Object.entries(meetingStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
      </div>
      {projects.error && <div className="agenda-filter-error" role="status">Proje seçenekleri alınamadı.
        <button className="workspace-link" type="button" onClick={projects.reload}>Tekrar dene</button></div>}
      <section ref={agenda} className="workspace-section agenda-surface" aria-labelledby="agenda-title">
        <header className="agenda-toolbar">
          <h2 ref={title} tabIndex={-1} id="agenda-title" aria-live="polite"
            onBlur={() => { if (returnFocus.current?.waiting) returnFocus.current = null; }}>
            {weekly ? weekLabel(filters.week) : 'Görüşme kayıtları'}
          </h2>
          {weekly ? <div className="agenda-week-controls" role="group" aria-label="Hafta seçimi">
            <button className="button button-secondary" type="button" aria-label="Önceki hafta" disabled={filters.week <= '1001-01-07'}
              onClick={() => change({ week: shiftDay(filters.week, -7) })}>←</button>
            <button className="button button-secondary" type="button" onClick={() => change({ week: monday(today) })}>Bu hafta</button>
            <button className="button button-secondary" type="button" aria-label="Sonraki hafta" disabled={filters.week >= '9998-12-25'}
              onClick={() => change({ week: shiftDay(filters.week, 7) })}>→</button>
          </div> : list.data && <p role="status">{list.data.meta.total} görüşme</p>}
        </header>
        {current.data === undefined ? <WorkspaceState error={current.error} reload={() => { title.current.focus(); current.reload(); }} pending={!current.error} />
          : weekly ? <Calendar week={filters.week} records={week.data} filters={filters} today={today} onOpen={onOpen} />
            : <>
              {list.data.data.length ? <ol className="agenda-list">{list.data.data.map((meeting) => <MeetingEntry
                key={meeting.id} meeting={meeting} records={list.data.data} onOpen={onOpen} dated />)}</ol>
                : <WorkspaceState title={list.data.meta.total ? 'Bu sayfada görüşme yok' : 'Eşleşen görüşme bulunamadı'} />}
              {(lastPage > 1 || filters.page > 1) && <nav className="project-pagination" aria-label="Görüşme sayfaları">
                <span>Sayfa {filters.page} / {lastPage}</span><div>
                  <button className="button button-secondary" type="button" disabled={filters.page <= 1}
                    onClick={() => change({ page: Math.min(filters.page - 1, lastPage) }, true)}>Önceki</button>
                  <button className="button button-secondary" type="button" disabled={filters.page >= lastPage}
                    onClick={() => change({ page: filters.page + 1 }, true)}>Sonraki</button>
                </div>
              </nav>}
            </>}
      </section>
      {selected && <MeetingDialog selected={selected.meeting} conflict={selected.conflict} role={user.role} onClose={close}
        onUpdate={(message) => { if (message) setNotice(message); current.reload(); }} />}
    </>
  );
}
