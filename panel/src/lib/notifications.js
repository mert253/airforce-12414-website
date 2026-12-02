// The member's own notifications: ordering, the bell's spoken label and in-panel links.
// Pure functions; the unread count shared with the top bar lives in notifications-store.js.
const INBOX = '/panel/gelen/';

// Unread first, then newest first.
export function sortInbox(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.read_at) !== Boolean(b.read_at)) return a.read_at ? 1 : -1;
    return new Date(b.created_at) - new Date(a.created_at) || b.id - a.id;
  });
}

export function unreadCount(list) {
  return list.filter((item) => !item.read_at).length;
}

export function bellLabel(count) {
  return count > 0 ? `${count} okunmamış bildirim` : 'Okunmamış bildirim yok';
}

// The database only stores '/panel/...' links; the screen checks again before it links to one.
export function safePanelLink(link) {
  return typeof link === 'string' && link.startsWith('/panel/') ? link : INBOX;
}
