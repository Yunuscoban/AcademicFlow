import { Link } from 'react-router';
import { WorkspaceHeading, WorkspaceState } from '../components/Workspace.jsx';
import { useWorkspaceResource } from '../workspace/useWorkspace.js';

export function DirectoryPage({ students = false }) {
  const { data, error, reload } = useWorkspaceResource(students ? '/students' : '/advisors');
  return (
    <>
      <WorkspaceHeading title={students ? 'Öğrenciler' : 'Danışmanlar'}>
        {students ? 'Etkin ve tamamlanmış projelerinizdeki öğrenciler.' : 'Proje başvurunuzda seçebileceğiniz danışmanlar.'}
      </WorkspaceHeading>
      {!data ? <WorkspaceState error={error} reload={reload} pending={!error} /> : data.data.length ? (
        <ul className="workspace-directory" aria-label={students ? 'Öğrenci listesi' : 'Danışman listesi'}>
          {data.data.map((person) => <li key={person.id}><span className="directory-initial" aria-hidden="true">{person.fullName.trim().charAt(0).toLocaleUpperCase('tr-TR')}</span><span>{person.fullName}</span></li>)}
        </ul>
      ) : <WorkspaceState title={students ? 'Henüz öğrenci yok' : 'Atanabilir danışman bulunamadı'} />}
      <Link className="workspace-link workspace-back" to="/projects">← Projelere dön</Link>
    </>
  );
}
