import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { NotificationRows, NotificationWriteError } from '../components/Notifications.jsx';
import { WorkspaceHeading } from '../components/Workspace.jsx';
import { useNotificationResource, useNotificationWrite } from '../context/NotificationContext.jsx';
import { notificationListPath, notificationPage, notificationPageSize, notificationQuery, unreadNotificationPath } from '../workspace/notifications.js';

const filters = [['all', 'Tümü'], ['unread', 'Okunmamış'], ['read', 'Okunan']];

export function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const { status, page } = notificationPage(params);
  const list = useNotificationResource(notificationListPath(notificationQuery({ status, page })));
  const count = useNotificationResource(unreadNotificationPath);
  const write = useNotificationWrite();
  const heading = useRef(null);
  const total = list.data?.meta.total;
  const last = Math.max(1, Math.ceil((total ?? 0) / notificationPageSize));
  const canMarkAll = !write.pending && !count.pending && (count.data?.data.count ?? 0) > 0;

  useEffect(() => {
    if (total != null && page > last) setParams(notificationQuery({ status, page: last }), { replace: true });
  }, [total, page, last, status, setParams]);

  function changePage(next) {
    heading.current.focus();
    setParams(notificationQuery({ status, page: next }));
  }

  return <>
    <WorkspaceHeading title="Bildirimler" action={
      <button type="button" className="button button-secondary" aria-disabled={!canMarkAll}
        onClick={() => { if (canMarkAll) write.markRead(); }}>Tümünü okundu işaretle</button>
    } />
    <section className="workspace-section notification-history" aria-labelledby="notification-history-title">
      <div className="notification-history-heading">
        <h2 id="notification-history-title" ref={heading} tabIndex={-1}>Bildirim geçmişi</h2>
        <div className="notification-filters" role="group" aria-label="Okunma durumuna göre filtrele">
          {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={status === value}
            onClick={() => { if (status !== value) setParams(notificationQuery({ status: value })); }}>{label}</button>)}
        </div>
      </div>
      <NotificationWriteError error={write.error} />
      {total != null && <p className="notification-results">{total} bildirim</p>}
      <NotificationRows resource={list} write={write} fallback={heading}
        empty={status === 'unread' ? 'Okunmamış bildirim yok.' : status === 'read' ? 'Okunan bildirim yok.' : 'Henüz bildirim yok.'} />
      {(page > 1 || last > 1) && <nav className="project-pagination notification-pagination" aria-label="Bildirim sayfaları">
        <span>Sayfa {page}{total != null ? ` / ${last}` : ''}</span>
        <div><button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => changePage(page - 1)}>Önceki</button>
          <button type="button" className="button button-secondary" disabled={total == null || page >= last} onClick={() => changePage(page + 1)}>Sonraki</button></div>
      </nav>}
    </section>
  </>;
}
