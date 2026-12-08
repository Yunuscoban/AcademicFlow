import { useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { NewProjectLink, ProjectEmptyState, ProjectTable, WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { projectFilters, projectLimits, projectQuery, projectStatuses, projectTypes, validProjectText } from '../workspace/projects.js';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

function Filters({ value, onChange }) {
  const applied = projectQuery({ ...value, page: 1 });
  const [invalid, setInvalid] = useState(null);
  const [draft, setDraft] = useState(null);
  const fields = draft?.applied === applied ? draft.fields : value;
  const error = invalid?.applied === applied ? invalid.message : undefined;

  function update(event) {
    const { name, value: nextValue } = event.currentTarget;
    if (name === 'q') setInvalid(null);
    setDraft({ applied, fields: { ...fields, [name]: nextValue } });
  }

  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const q = data.get('q').trim();
    if (q && (!validProjectText(q, projectLimits.title) || /\p{Cc}/u.test(q))) {
      setInvalid({ applied, message: 'Başlık araması en fazla 200 karakter içermelidir.' });
      event.currentTarget.elements.q.focus();
      return;
    }
    setInvalid(null);
    setDraft(null);
    onChange({ q, type: data.get('type'), status: data.get('status'), page: 1, pageSize: Number(data.get('pageSize')) });
  }

  return (
    <form className="project-filters" role="search" aria-label="Proje filtreleri" onSubmit={submit}>
      <div className="form-field project-search-field"><label htmlFor="project-search">Başlığa göre ara</label>
        <input className="form-input" id="project-search" type="search" name="q" value={fields.q} onChange={update} placeholder="Proje başlığı" aria-invalid={error ? true : undefined} aria-describedby={error ? 'project-search-error' : undefined} />
        {error && <p className="field-error" role="alert" id="project-search-error">{error}</p>}
      </div>
      <div className="form-field"><label htmlFor="project-type-filter">Tür</label>
        <select id="project-type-filter" className="form-input" name="type" value={fields.type} onChange={update}>
          <option value="">Tüm türler</option>{Object.entries(projectTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="form-field"><label htmlFor="project-status-filter">Durum</label>
        <select id="project-status-filter" className="form-input" name="status" value={fields.status} onChange={update}>
          <option value="">Tüm durumlar</option>{Object.entries(projectStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="form-field"><label htmlFor="project-page-size">Sayfa boyutu</label>
        <select id="project-page-size" className="form-input" name="pageSize" value={fields.pageSize} onChange={update}>
          {[...new Set([10, 20, 50, value.pageSize])].sort((a, b) => a - b).map((count) => <option key={count}>{count}</option>)}
        </select>
      </div>
      <button type="submit" className="button button-primary">Uygula</button>
    </form>
  );
}

export function ProjectListPage() {
  const { session: { user } } = useAuth();
  const { state } = useLocation();
  const resultsTitle = useRef(null);
  const [params, setParams] = useSearchParams();
  const value = projectFilters(params);
  const query = projectQuery(value);
  const filtered = value.q || value.type || value.status;
  const { data, error, reload } = useWorkspaceResource(`/projects${query}`);
  const total = data?.meta.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / value.pageSize));
  function navigateFromResults(query) {
    resultsTitle.current.focus();
    setParams(query.slice(1));
  }
  const onPage = (page) => navigateFromResults(projectQuery({ ...value, page }));

  return (
    <>
      <WorkspaceHeading title={user.role === 'student' ? 'Projelerim' : 'Atanan projeler'} action={user.role === 'student' && <NewProjectLink />}>
        {user.role === 'student' ? 'Başvurularınızı ve proje ilerlemenizi takip edin.' : 'Başvuruları ve öğrencilerinizin ilerlemesini inceleyin.'}
      </WorkspaceHeading>
      {state?.notice && <p className="feedback feedback-success" role="status">{state.notice}</p>}
      <Filters value={value} onChange={(next) => setParams(projectQuery(next).slice(1))} />
      <section className="workspace-section" aria-labelledby="project-results-title">
        <div className="workspace-section-heading project-results">
          <div className="project-results-summary">
            <h2 id="project-results-title" ref={resultsTitle} tabIndex={-1}>Proje sonuçları</h2>
            {data && <p role="status">{total} proje</p>}
          </div>
          {filtered && <button className="workspace-link" type="button" onClick={() => navigateFromResults('')}>Filtreleri temizle</button>}
        </div>
        {!data ? <WorkspaceState error={error} reload={() => { resultsTitle.current.focus(); reload(); }} pending={!error} /> : <>
          {data.data.length ? <ProjectTable projects={data.data} role={user.role} listQuery={query} />
            : total || filtered ? <WorkspaceState title={total ? 'Bu sayfada kayıt yok' : 'Eşleşen proje bulunamadı'} />
              : <ProjectEmptyState role={user.role} />}
          {!!total && <nav className="project-pagination" aria-label="Proje sayfaları"><span>Sayfa {value.page} / {lastPage}</span>
            <div><button className="button button-secondary" type="button" disabled={value.page <= 1} onClick={() => onPage(Math.min(value.page - 1, lastPage))}>Önceki</button>
              <button className="button button-secondary" type="button" disabled={value.page >= lastPage} onClick={() => onPage(value.page + 1)}>Sonraki</button></div>
          </nav>}
        </>}
      </section>
    </>
  );
}
