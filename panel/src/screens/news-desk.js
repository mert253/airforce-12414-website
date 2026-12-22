// /panel/yayin/ — Yayın masası (publisher): versions waiting for review, articles with a missing
// check (English missing, cover not approved for publication, no alt text) and the last ten
// publish requests. Rows link to the editor and, when the page is live, to the live page.
// While a request is queued or building the screen asks again every 10 s; that status call
// is also what moves the publish queue.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { apiFetch } from '../lib/api.js';
import { PENDING_REQUEST, REQUEST_TONES, deskQueues, requestKindLabel } from '../lib/article-state.js';
import { readAll } from '../lib/read-all.js';
import { formatIstanbul } from '../lib/format.js';
import { StatusPill } from '../components/status-pill.js';
import { POLL_MS } from '../components/publish-card.js';

const CODES = { tr: 'TR', en: 'EN' };
const STATUS_BATCH = 20; // /api/panel/publish-status accepts at most 20 ids

// The latest live publish request of each page that is live now: publish-status gives its URL.
function liveRequestIds(live, liveRequests) {
  const ids = new Map();
  for (const row of live) {
    if (!row.version_id) continue;
    const request = liveRequests.find((item) => item.article_id === row.article_id && item.lang === row.lang
      && item.version_id === row.version_id);
    if (request) ids.set(request.id, `${row.article_id}:${row.lang}`);
  }
  return ids;
}

async function statuses(ids) {
  const found = new Map();
  for (let start = 0; start < ids.length; start += STATUS_BATCH) {
    const batch = ids.slice(start, start + STATUS_BATCH);
    try {
      const body = await apiFetch(`/api/panel/publish-status?ids=${batch.join(',')}`);
      for (const row of body?.requests || []) found.set(row.id, row);
    } catch {
      // No live links or messages this time; the queues still show.
    }
  }
  return found;
}

// `known` holds the live addresses already asked for: a live request never changes, so a polling
// round asks only about new ones and about the requests on the screen.
async function loadDesk(known) {
  const [articles, versions, live, liveRequests, recent, directory] = await Promise.all([
    readAll((from, to) => supabase.from('articles').select('id, slug').order('id').range(from, to)),
    readAll((from, to) => supabase.from('article_versions').select('id, article_id, lang, number, status, title, author_id, updated_at, cover_asset_id, cover_alt').order('id').range(from, to)),
    supabase.from('desired_live').select('article_id, lang, version_id'),
    supabase.from('publish_requests').select('id, article_id, lang, version_id')
      .eq('kind', 'publish').eq('status', 'live').order('id', { ascending: false }).limit(200),
    supabase.from('publish_requests').select('id, kind, lang, status, error, article_id, created_at')
      .order('id', { ascending: false }).limit(10),
    supabase.rpc('member_directory'),
  ]);
  if (articles.error || versions.error || live.error || recent.error) throw new Error('read failed');

  const coverIds = [...new Set(versions.data.map((version) => version.cover_asset_id).filter(Boolean))];
  const covers = {};
  if (coverIds.length) {
    const { data } = await supabase.from('media_assets').select('id, visibility').in('id', coverIds);
    for (const asset of data || []) covers[asset.id] = asset.visibility;
  }

  const pages = liveRequestIds(live.data, liveRequests.data || []);
  const found = await statuses([...new Set([...recent.data.map((row) => row.id), ...[...pages.keys()].filter((id) => !known.has(id))])]);
  for (const id of pages.keys()) if (found.get(id)?.liveUrl) known.set(id, found.get(id).liveUrl);
  const liveUrls = {};
  for (const [requestId, page] of pages) if (known.has(requestId)) liveUrls[page] = known.get(requestId);
  const requests = recent.data.map((row) => ({ ...row, ...(found.get(row.id) ? { status: found.get(row.id).status } : {}) }));
  const messages = Object.fromEntries([...found.values()].map((row) => [row.id, row.message]));

  return {
    queues: deskQueues({ articles: articles.data, versions: versions.data, live: live.data, covers, requests }),
    liveUrls,
    messages,
    names: Object.fromEntries((directory.data || []).map((member) => [member.id, member.display_name])),
  };
}

function LiveLinks({ articleId, live, liveUrls }) {
  const links = ['tr', 'en'].filter((lang) => live?.[lang] && liveUrls[`${articleId}:${lang}`]);
  if (links.length === 0) return null;
  return html`
    <p class="row-meta desk-live">
      ${links.map((lang) => html`
        <a href=${liveUrls[`${articleId}:${lang}`]} target="_blank" rel="noopener">Canlı sayfa (${CODES[lang]})</a>
      `)}
    </p>
  `;
}

function Queue({ id, title, empty, rows, renderRow }) {
  return html`
    <section class="card stack" aria-labelledby=${id}>
      <h2 class="card-title" id=${id}>${title}</h2>
      ${rows.length === 0
        ? html`<p class="card-text muted">${empty}</p>`
        : html`<ul class="row-list" aria-labelledby=${id}>${rows.map(renderRow)}</ul>`}
    </section>
  `;
}

export function NewsDeskScreen() {
  const [desk, setDesk] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [round, setRound] = useState(0);
  const [stale, setStale] = useState(false);
  const loaded = useRef(false);
  const known = useRef(new Map());

  // The first load failing is an error; a failed polling round keeps the last data, shows a
  // non-blocking warning and tries again at the next round.
  useEffect(() => {
    let stopped = false;
    let timer = null;
    const again = () => { timer = setTimeout(() => setRound((value) => value + 1), POLL_MS); };
    loadDesk(known.current).then((next) => {
      if (stopped) return;
      loaded.current = true;
      setDesk(next);
      setLoadError(null);
      setStale(false);
      if (next.queues.recent.some((row) => PENDING_REQUEST.includes(row.status))) again();
    }).catch(() => {
      if (stopped) return;
      if (loaded.current) { setStale(true); again(); }
      else setLoadError('Yayın masası okunamadı. Sayfayı yenileyip tekrar deneyin.');
    });
    return () => { stopped = true; clearTimeout(timer); };
  }, [round]);

  const heading = html`
    <header class="screen-heading">
      <p class="screen-kicker"><a href="/panel/haberler/">Haberler</a></p>
      <h1 class="screen-title" tabindex="-1">Yayın masası</h1>
    </header>
  `;
  if (loadError) return html`${heading}<p class="form-message is-error" role="alert">${loadError}</p>`;
  if (!desk) return html`${heading}<p class="card-text muted" role="status">Yayın masası yükleniyor…</p>`;

  const { queues, liveUrls, messages, names } = desk;
  const editor = (articleId) => `/panel/haberler/${articleId}/`;
  return html`
    ${heading}
    ${stale && html`<p class="form-message is-error" role="status">Güncellenemedi; yeniden denenecek.</p>`}
    <${Queue} id="desk-review" title="İnceleme bekliyor" empty="İnceleme bekleyen sürüm yok." rows=${queues.review}
      renderRow=${(row) => html`
        <li class="row desk-row" key=${row.versionId}>
          <a class="row-title" href=${editor(row.articleId)}>${row.title}</a>
          <p class="row-meta">${CODES[row.lang]} · ${names[row.authorId] || 'Bilinmiyor'} · ${formatIstanbul(row.updatedAt, 'datetime')}</p>
          <${LiveLinks} articleId=${row.articleId} live=${row.live} liveUrls=${liveUrls} />
        </li>
      `} />
    <${Queue} id="desk-checks" title="Eksik kontroller" empty="Eksik kontrol yok." rows=${queues.checks}
      renderRow=${(row) => html`
        <li class="row desk-row" key=${row.articleId}>
          <a class="row-title" href=${editor(row.articleId)}>${row.title}</a>
          <ul class="desk-problems">${row.problems.map((problem) => html`<li>${problem}</li>`)}</ul>
          <${LiveLinks} articleId=${row.articleId} live=${row.live} liveUrls=${liveUrls} />
        </li>
      `} />
    <${Queue} id="desk-recent" title="Son yayınlar" empty="Henüz yayın isteği yok." rows=${queues.recent}
      renderRow=${(row) => html`
        <li class="row desk-row" key=${row.id}>
          <div class="desk-row-head">
            <a class="row-title" href=${editor(row.articleId)}>${row.title || 'Haber'}</a>
            <${StatusPill} tone=${REQUEST_TONES[row.status]}>${row.statusLabel}<//>
          </div>
          <p class="row-meta">${requestKindLabel(row.kind)} · ${CODES[row.lang]} · ${formatIstanbul(row.createdAt, 'datetime')}</p>
          ${row.status === 'failed' && messages[row.id] && html`<p class="field-error">${messages[row.id]}</p>`}
          ${row.kind === 'publish' && html`<${LiveLinks} articleId=${row.articleId}
            live=${{ [row.lang]: row.live[row.lang] }} liveUrls=${liveUrls} />`}
        </li>
      `} />
  `;
}
