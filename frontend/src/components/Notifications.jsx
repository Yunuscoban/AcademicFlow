import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { workspaceErrorMessage } from '../api/workspace.js';
import { useNotificationResource, useNotificationWrite } from '../context/NotificationContext.jsx';
import { notificationBadge, notificationDate, notificationPreview, notificationPresentation, unreadNotificationPath } from '../workspace/notifications.js';
import { WorkspaceState } from './Workspace.jsx';

const iconPaths = {
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 10h18c0-2-3-3-3-10 M10 21h4',
  project: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6',
  meeting: 'M4 6h16v14H4z M8 3v6 M16 3v6 M4 11h16 M8 15h3',
  feedback: 'M4 5h16v12H9l-5 4z M8 9h8 M8 13h5',
  unavailable: 'M7 5h10v14H7z M5 20 19 4',
};

function NotificationIcon({ name }) {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={iconPaths[name]} />
  </svg>;
}

function NotificationItem({ item, write, refreshing, fallback, onVisit }) {
  const { title, icon, href, projectTitle } = notificationPresentation(item);
  const unread = item.readAt === null;
  const retainFocus = useCallback((node) => {
    if (node) return () => {
      if (document.activeElement === node) fallback.current?.focus({ preventScroll: true });
    };
  }, [fallback]);

  return <li className="notification-item" data-unread={unread}>
    <span className="notification-type"><NotificationIcon name={icon} /></span>
    <div className="notification-copy">
      {href ? <Link ref={retainFocus} className="notification-target" to={href}
        state={{ fromNotification: true }} onClick={onVisit}>{title}</Link> : <strong>{title}</strong>}
      {projectTitle && <p>{projectTitle}</p>}
      <time dateTime={item.createdAt}>{notificationDate(item.createdAt)}</time>
    </div>
    {unread ? <>
      <button type="button" ref={retainFocus} className="notification-read"
        aria-label={`${title}, okundu işaretle`} aria-disabled={write.pending || refreshing}
        onClick={() => { if (!write.pending && !refreshing) write.markRead(item.id); }}>Okundu işaretle</button>
      <span className="notification-unread">Okunmadı</span>
    </> : <span className="notification-read-label">Okundu</span>}
  </li>;
}

export function NotificationRows({ resource, write, fallback, empty, limit, onVisit }) {
  if (!resource.data) return <WorkspaceState error={resource.error} pending={!resource.error}
    reload={() => { fallback.current?.focus({ preventScroll: true }); resource.reload(); }} />;
  const items = resource.data.data;
  if (!items.length) return <WorkspaceState title={empty} />;
  return <ol className="notification-rows">
    {items.slice(0, limit ?? items.length).map((item) => <NotificationItem key={item.id}
      item={item} write={write} refreshing={resource.pending} fallback={fallback} onVisit={onVisit} />)}
  </ol>;
}

function notificationErrorText(error) {
  if (!error) return '';
  return error.code === 'NETWORK_ERROR' || error.status >= 500 || error.code === 'UNEXPECTED_RESPONSE'
    ? 'Okuma işlemi doğrulanamadı. Güncel durumu kontrol edip gerekirse tekrar deneyin.' : workspaceErrorMessage(error);
}

export function NotificationWriteError({ error }) {
  return error && <p className="feedback feedback-error">{notificationErrorText(error)}</p>;
}

function NotificationPreview({ id, close }) {
  const { pathname } = useLocation();
  const resource = useNotificationResource(notificationPreview);
  const write = useNotificationWrite();
  const heading = useRef(null);
  return <section className="notification-preview" id={id} aria-labelledby={`${id}-title`}>
    <header><h2 id={`${id}-title`} ref={heading} tabIndex={-1}>Son bildirimler</h2></header>
    <div className="notification-preview-body">
      <NotificationWriteError error={write.error} />
      <NotificationRows resource={resource} write={write} fallback={heading} empty="Henüz bildirim yok." limit={4} onVisit={() => close(false)} />
    </div>
    <footer><Link className="workspace-link" to="/notifications" onClick={() => close(pathname === '/notifications')}>Tüm bildirimleri gör <span aria-hidden="true">↗</span></Link></footer>
  </section>;
}

export function NotificationBell() {
  const resource = useNotificationResource(unreadNotificationPath);
  const { message, error } = useNotificationWrite();
  const count = resource.data?.data.count;
  const badge = notificationBadge(count);
  const { key } = useLocation();
  const [openedFor, setOpenedFor] = useState(null);
  const root = useRef(null);
  const trigger = useRef(null);
  const id = useId();
  const open = openedFor === key;

  const close = useCallback((restore) => {
    if (restore) trigger.current?.focus();
    setOpenedFor(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(event) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        const focused = root.current?.contains(document.activeElement);
        if (focused) event.preventDefault();
        close(focused);
      }
    }
    function onPointer(event) {
      if (!root.current?.contains(event.target)) close(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, close]);

  return <div className="notification-control" ref={root} onBlur={(event) => {
    if (event.relatedTarget && !root.current?.contains(event.relatedTarget)) close(false);
  }}>
    <button ref={trigger} className="notification-bell" type="button" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={`Bildirimler${count != null ? `, ${count} okunmamış` : ''}`}
      onClick={() => open ? close(false) : setOpenedFor(key)}>
      <NotificationIcon name="bell" />
      {badge && <span className="notification-badge" aria-hidden="true">{badge}</span>}
    </button>
    {open && <NotificationPreview id={id} close={close} />}
    <span className="sr-only" role="alert">{notificationErrorText(error)}</span>
    <span className="sr-only" role="status">{message}</span>
  </div>;
}
