// /panel/gelen/ — the member's notifications, unread on top. Opening one marks it read and goes
// to its screen; "Tümünü okundu say" clears the rest. Rows come from RLS, so only the member's own.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { formatIstanbul } from '../lib/format.js';
import { filterInbox, inboxEmptyText, markAllMessage, safePanelLink, sortInbox, unreadCount } from '../lib/notifications.js';
import { refreshUnread } from '../lib/notifications-store.js';
import { StatusPill } from '../components/status-pill.js';

const LIMIT = 100;

export function InboxScreen() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('all');

  useEffect(() => {
    let stopped = false;
    supabase.from('notifications').select('id, kind, title, link, created_at, read_at')
      .order('id', { ascending: false }).limit(LIMIT).then(({ data, error: failure }) => {
        if (stopped) return;
        if (failure) return setError('Bildirimler okunamadı. Bağlantınızı kontrol edip sayfayı yenileyin.');
        setRows(data || []);
      });
    return () => { stopped = true; };
  }, []);

  const markRead = async (id) => {
    const { error: failure } = await supabase.from('notifications')
      .update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null);
    if (!failure) {
      setRows((list) => list.map((item) => (item.id === id && !item.read_at ? { ...item, read_at: new Date().toISOString() } : item)));
    }
    refreshUnread();
  };

  const markAll = async () => {
    setBusy(true);
    setMessage('');
    const stamp = new Date().toISOString();
    const { data, error: failure } = await supabase.from('notifications')
      .update({ read_at: stamp }).is('read_at', null).select('id');
    setBusy(false);
    if (failure) return setMessage('İşlem tamamlanamadı. Sayfayı yenileyip tekrar deneyin.');
    const done = new Set((data || []).map((item) => item.id));
    setRows((list) => list.map((item) => (item.read_at || !done.has(item.id) ? item : { ...item, read_at: stamp })));
    setMessage(markAllMessage(done.size));
    refreshUnread();
  };

  const list = rows ? filterInbox(sortInbox(rows), view) : [];
  const unread = rows ? unreadCount(rows) : 0;

  return html`
    <header class="screen-heading screen-heading-actions">
      <div class="screen-heading">
        <p class="screen-kicker">${rows ? (unread > 0 ? `${unread} okunmamış` : 'Hepsi okundu') : ''}</p>
        <h1 class="screen-title" tabindex="-1">Gelen kutusu</h1>
      </div>
      ${unread > 0 && html`
        <button type="button" class="button button-secondary" disabled=${busy} onClick=${markAll}>Tümünü okundu say</button>
      `}
    </header>
    <p class="sr-status" role="status">${message}</p>
    ${error && html`<p class="card" role="alert">${error}</p>`}
    ${!error && rows === null && html`<p class="muted" role="status">Bildirimler yükleniyor…</p>`}
    ${rows && rows.length > 0 && html`
      <div class="row-actions" role="group" aria-label="Bildirim görünümü">
        ${[['all', `Tümü (${rows.length})`], ['unread', `Okunmamış (${unread})`]].map(([key, label]) => html`
          <button type="button" class=${`button ${view === key ? 'button-primary' : 'button-secondary'}`}
            aria-pressed=${view === key} onClick=${() => setView(key)}>${label}</button>
        `)}
      </div>
    `}
    ${rows && list.length === 0 && html`
      <section class="card"><p class="card-text">${inboxEmptyText(view, rows.length)}</p></section>
    `}
    ${list.length > 0 && html`
      <ul class="inbox-list">
        ${list.map((item) => html`
          <li key=${item.id}>
            <a class=${`inbox-item${item.read_at ? '' : ' is-unread'}`} href=${safePanelLink(item.link)}
              onClick=${() => { if (!item.read_at) markRead(item.id); }}>
              <span class="inbox-title">${item.title}</span>
              <span class="inbox-meta">
                ${!item.read_at && html`<${StatusPill} tone="warn">Okunmadı<//>`}
                <span>${formatIstanbul(item.created_at, 'datetime')}</span>
              </span>
            </a>
          </li>
        `)}
      </ul>
    `}
  `;
}
