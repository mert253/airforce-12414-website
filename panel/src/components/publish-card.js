// The editor's publish card for one language (publisher only) and the version history.
// A publish or withdraw is confirmed in a dialog; the idempotency key is made when the dialog
// opens, so pressing again inside it repeats the same request. The request is then followed
// through /api/panel/publish-status every 10 s (that polling is also what moves the queue)
// until it is live or failed. Reopening the editor resumes from the latest publish_requests row.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { apiFetch } from '../lib/api.js';
import { PENDING_REQUEST, publishControls, statusLabel, withdrawConfirmText } from '../lib/article-state.js';
import { formatIstanbul } from '../lib/format.js';
import { ConfirmDialog } from './confirm-dialog.js';

export const POLL_MS = 10_000;
// Answers in a row without the followed request (deleted, or not visible any more) before giving up.
export const LOST_AFTER = 3;
export const LOST_MESSAGE = 'Durum alınamadı. Sayfayı yenileyin.';
const CODES = { tr: 'TR', en: 'EN' };
const LONG = { tr: 'Türkçe', en: 'İngilizce' };

// Follows one request: asks for its state at once, then every POLL_MS while it is queued or
// building. One timer at a time; stops on live/failed and when the screen goes away.
// onSettled runs once when a request seen pending reaches live or failed. After LOST_AFTER
// answers in a row without the request's row, polling stops and `lost` is true.
export function useTrackedRequest(latest, onSettled) {
  const [request, setRequest] = useState(latest || null);
  const [lost, setLost] = useState(false);
  const settled = useRef(onSettled);
  settled.current = onSettled;

  // A newer row from a reload (another tab, a new request) replaces the one followed here.
  useEffect(() => {
    if (latest && (!request || latest.id > request.id)) setRequest(latest);
  }, [latest?.id]);

  const id = request?.id;
  useEffect(() => {
    if (!id) return undefined;
    let stopped = false;
    let timer = null;
    let sawPending = PENDING_REQUEST.includes(request.status);
    let missing = 0;
    setLost(false);
    async function tick() {
      let next = null;
      let answered = false;
      try {
        const body = await apiFetch(`/api/panel/publish-status?ids=${id}`);
        answered = true;
        next = body?.requests?.find((row) => row.id === id) || null;
      } catch {
        next = null; // offline or a server error: ask again at the next tick
      }
      if (stopped) return;
      if (answered && !next) {
        missing += 1;
        if (missing >= LOST_AFTER) { setLost(true); return; }
      }
      if (next) {
        missing = 0;
        setRequest((current) => (current && current.id === id ? { ...current, ...next } : current));
        if (!PENDING_REQUEST.includes(next.status)) {
          if (sawPending) settled.current?.();
          return;
        }
        sawPending = true;
      }
      timer = setTimeout(tick, POLL_MS);
    }
    tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id]);

  return [request, setRequest, lost];
}

export function PublishCard({ article, lang, versions, live, latestRequest, onSettled }) {
  const [request, setRequest, lost] = useTrackedRequest(latestRequest, onSettled);
  const [dialog, setDialog] = useState(null); // { kind, key }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const controls = publishControls({ lang, versions, live, request });
  const { candidate, publish, withdraw } = controls;
  const code = CODES[lang];
  const hintId = `publish-${lang}-hint`;
  const heading = useRef(null);

  function open(kind) {
    setError(null);
    setDialog({ kind, key: crypto.randomUUID() });
  }

  async function confirm() {
    if (!dialog) return;
    const { kind, key } = dialog;
    setBusy(true);
    setError(null);
    try {
      const body = { idempotencyKey: key, kind, articleId: article.id, lang };
      if (kind === 'publish') body.versionId = candidate.id;
      const result = await apiFetch('/api/panel/publish', { method: 'POST', body });
      setRequest((current) => (current?.id === result.requestId ? { ...current, status: result.status } : {
        id: result.requestId, kind, lang, version_id: body.versionId || null, status: result.status,
        error: null, message: null, liveUrl: null,
      }));
      setDialog(null);
      // The button that opened the dialog is disabled now, so the card's heading takes the focus.
      setTimeout(() => { if (document.activeElement === document.body) heading.current?.focus(); }, 60);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return html`
    <section class="card stack news-publish" aria-label=${`${code} yayın`}>
      <h2 class="card-title" tabindex="-1" ref=${heading}>Yayın</h2>
      ${publish && (publish.href
        ? html`<a class="button button-primary news-publish-action" href=${publish.href} target="_blank" rel="noopener">${publish.label}</a>`
        : html`<button type="button" class="button button-primary news-publish-action" disabled=${publish.disabled}
            aria-describedby=${publish.hint ? hintId : undefined} onClick=${() => open('publish')}>${publish.label}</button>`)}
      ${publish?.hint && html`<p class="field-hint" id=${hintId}>${publish.hint}</p>`}
      ${controls.message && html`<p class="form-message is-error" role="alert">${controls.message}</p>`}
      ${controls.note && html`<p class="form-message is-success" role="status">${controls.note}</p>`}
      ${lost && html`<p class="form-message is-error" role="alert">${LOST_MESSAGE}</p>`}
      ${withdraw && html`
        <button type="button" class="button button-secondary news-publish-action" disabled=${withdraw.disabled}
          onClick=${() => open('withdraw')}>${withdraw.label}</button>
      `}
      ${!publish && !withdraw && !controls.note && !controls.message && html`
        <p class="row-meta">Yayımlanacak onaylı sürüm yok.</p>
      `}
      <${ConfirmDialog} open=${dialog?.kind === 'publish'} title="Haberi yayımla" confirmLabel="Yayımla"
        busy=${busy} error=${dialog?.kind === 'publish' ? error : null} onConfirm=${confirm} onClose=${() => setDialog(null)}>
        <p>${LONG[lang]} sürüm ${candidate?.number ?? ''} canlı sitede yayımlanacak.</p>
      <//>
      <${ConfirmDialog} open=${dialog?.kind === 'withdraw'} title="Yayından kaldır" confirmLabel="Yayından kaldır" destructive
        busy=${busy} error=${dialog?.kind === 'withdraw' ? error : null} onConfirm=${confirm} onClose=${() => setDialog(null)}>
        <p>${withdrawConfirmText(lang)}</p>
      <//>
    </section>
  `;
}

const AUDIT_LABELS = { 'publish.request': 'Yayın istendi', 'withdraw.request': 'Yayından kaldırma istendi' };

// Every version of one language with its approver and date, then the publish and withdraw
// requests from audit_log (readable by publisher and admin; others see only the versions).
export function VersionHistory({ lang, versions, audit = [], names = {} }) {
  const code = CODES[lang];
  const entries = audit.filter((row) => AUDIT_LABELS[row.action] && (row.details?.lang === lang
    || (lang === 'en' && row.action === 'withdraw.request' && row.details?.lang === 'tr')));
  if (versions.length === 0 && entries.length === 0) return null;
  const who = (id) => names[id] || 'Bilinmiyor';
  return html`
    <section class="card stack news-history" aria-label=${`${code} sürüm geçmişi`}>
      <h2 class="card-title">Sürüm geçmişi</h2>
      <ul class="row-list">
        ${versions.map((version) => {
          const reviewed = version.reviewed_by && ['approved', 'superseded'].includes(version.status);
          const at = reviewed && version.reviewed_at ? version.reviewed_at : version.updated_at;
          return html`
            <li class="row" key=${version.id}>
              <p class="row-title">Sürüm ${version.number} · ${statusLabel(version.status)}</p>
              <p class="row-meta">
                ${reviewed ? `Onaylayan: ${who(version.reviewed_by)} · ` : ''}${formatIstanbul(at, 'datetime')}
              </p>
            </li>
          `;
        })}
      </ul>
      ${entries.length > 0 && html`
        <h3 class="news-history-title">Yayın kayıtları</h3>
        <ul class="row-list">
          ${entries.map((row) => html`
            <li class="row" key=${row.id}>
              <p class="row-title">${AUDIT_LABELS[row.action]}${row.details?.lang !== lang ? ' (Türkçe ile birlikte)' : ''}</p>
              <p class="row-meta">${who(row.actor)} · ${formatIstanbul(row.at, 'datetime')}</p>
            </li>
          `)}
        </ul>
      `}
    </section>
  `;
}
