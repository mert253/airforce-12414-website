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

// Inbox view: 'unread' or 'all' (anything else shows all).
export function filterInbox(list, view) {
  return view === 'unread' ? list.filter((item) => !item.read_at) : [...list];
}

export function inboxEmptyText(view, total) {
  if (view === 'unread' && total > 0) return 'Okunmamış bildirim yok. Tüm bildirimleri görmek için “Tümü”nü seçin.';
  return 'Henüz bildiriminiz yok.';
}

const KIND_LABELS = {
  'task.assigned': 'Görev atandı',
  'task.review': 'Görev kontrolü',
  'task.unblocked': 'Görev başlayabilir',
  'task.reminder': 'Görev hatırlatması',
  'task.merged': 'Görev birleştirildi',
  'meeting.cancelled': 'Toplantı iptal',
  'meeting.changed': 'Toplantı değişti',
  'article.changes': 'Haber düzeltmesi',
  'article.review': 'Haber incelemede',
};

// Short Turkish label for a notification kind; unknown kinds get a neutral default.
export function kindLabel(kind) {
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : 'Bildirim';
}

export function markAllMessage(count) {
  return count > 0 ? `${count} bildirim okundu olarak işaretlendi.` : 'Okunmamış bildirim yoktu.';
}

export function bellLabel(count) {
  return count > 0 ? `${count} okunmamış bildirim` : 'Okunmamış bildirim yok';
}

// The database only stores '/panel/...' links; the screen checks again before it links to one.
export function safePanelLink(link) {
  return typeof link === 'string' && link.startsWith('/panel/') ? link : INBOX;
}
