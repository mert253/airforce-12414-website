// /panel/haberler/ — every article with its TR and EN state, filters (remembered in this
// browser) and the "Yeni haber" entry. Reading is open to author | publisher | media | mentor | pm.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { readAll } from '../lib/read-all.js';
import { formatIstanbul } from '../lib/format.js';
import { EMPTY_FILTERS, LANGUAGE_TONES, buildNewsRows, filterNewsRows } from '../lib/article-state.js';
import { StatusPill } from '../components/status-pill.js';

const STORAGE_KEY = 'af-panel-news-filters';
const CATEGORIES = ['Takımdan', 'Özel Günler', 'FRC Gelişmeleri', 'Teknik'];
const STATUS_OPTIONS = [
  ['', 'Tümü'], ['draft', 'Taslak'], ['in_review', 'İncelemede'], ['changes_requested', 'Düzeltme istendi'],
  ['approved', 'Onaylandı'], ['live', 'Yayında'],
];

function readFilters() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return saved && typeof saved === 'object' ? { ...EMPTY_FILTERS, ...saved } : EMPTY_FILTERS;
  } catch {
    return EMPTY_FILTERS;
  }
}

function writeFilters(filters) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(filters)); } catch { /* private mode: not remembered */ }
}

function Select({ id, label, value, options, onChange }) {
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <select class="field-input" id=${id} value=${value} onChange=${(event) => onChange(event.currentTarget.value)}>
        ${options.map(([optionValue, optionLabel]) => html`<option value=${optionValue}>${optionLabel}</option>`)}
      </select>
    </div>
  `;
}

function LanguagePill({ lang, state }) {
  return html`<${StatusPill} tone=${LANGUAGE_TONES[state]}>${lang}: ${state}<//>`;
}

export function NewsListScreen({ profile }) {
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [loadError, setLoadError] = useState(null);
  const [filters, setFilters] = useState(readFilters);
  const [attempt, setAttempt] = useState(0);
  const canWrite = ['author', 'publisher'].some((grant) => profile.grants.includes(grant));

  useEffect(() => {
    setLoadError(null);
    Promise.all([
      readAll((from, to) => supabase.from('articles').select('id, slug, category, created_by, created_at').order('id').range(from, to)),
      readAll((from, to) => supabase.from('article_versions').select('id, article_id, lang, number, status, title, author_id, updated_at').order('id').range(from, to)),
      supabase.from('desired_live').select('article_id, lang, version_id'),
      supabase.rpc('member_directory'),
    ]).then(([articles, versions, live, directory]) => {
      if (articles.error || versions.error) { setLoadError('Haberler okunamadı. Bağlantınızı kontrol edip tekrar deneyin.'); return; }
      // desired_live is readable by author | publisher only; others see no "yayında" state.
      setRows(buildNewsRows(articles.data || [], versions.data || [], live.error ? [] : live.data || []));
      setNames(Object.fromEntries((directory.data || []).map((member) => [member.id, member.display_name])));
    }).catch(() => setLoadError('Haberler okunamadı. Bağlantınızı kontrol edip tekrar deneyin.'));
  }, [attempt]);

  function change(key) {
    return (value) => setFilters((current) => {
      const next = { ...current, [key]: value };
      writeFilters(next);
      return next;
    });
  }

  const authors = rows ? [...new Set(rows.flatMap((row) => row.authors))] : [];
  const shown = rows ? filterNewsRows(rows, filters) : [];

  return html`
    <header class="screen-heading screen-heading-actions">
      <h1 class="screen-title" tabindex="-1">Haberler</h1>
      ${canWrite && html`<a class="button button-primary" href="/panel/haberler/yeni/">Yeni haber</a>`}
    </header>
    <section class="card news-filters" aria-label="Filtreler">
      <${Select} id="news-status" label="Durum" value=${filters.status} options=${STATUS_OPTIONS} onChange=${change('status')} />
      <${Select} id="news-lang" label="Dil" value=${filters.lang}
        options=${[['', 'Tümü'], ['tr', 'TR'], ['en', 'EN']]} onChange=${change('lang')} />
      <${Select} id="news-author" label="Yazar" value=${filters.author}
        options=${[['', 'Tümü'], ...authors.map((id) => [id, names[id] || 'Bilinmiyor'])]} onChange=${change('author')} />
      <${Select} id="news-category" label="Kategori" value=${filters.category}
        options=${[['', 'Tümü'], ...CATEGORIES.map((name) => [name, name])]} onChange=${change('category')} />
      <label class="choice news-filter-missing">
        <input type="checkbox" checked=${filters.missingTranslation}
          onChange=${(event) => change('missingTranslation')(event.currentTarget.checked)} />
        Çevirisi eksik
      </label>
    </section>
    ${loadError && html`
      <section class="card" role="alert">
        <p class="card-text">${loadError}</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>`}
    ${!rows && !loadError && html`<p class="card-text muted" role="status">Haberler yükleniyor…</p>`}
    ${rows && html`
      <p class="sr-status" role="status">${shown.length} haber</p>
      ${shown.length === 0
        ? html`<section class="card"><p class="card-text muted">${rows.length ? 'Bu filtrelerle haber yok.' : 'Henüz haber yok.'}</p></section>`
        : html`
          <section class="card">
            <ul class="row-list" aria-label="Haber listesi">
              ${shown.map((row) => html`
                <li class="row news-row" key=${row.id}>
                  <div class="row-main">
                    <a class="row-title" href=${`/panel/haberler/${row.id}/`}>${row.title}</a>
                    <p class="row-meta">
                      ${row.category} · ${names[row.authors[0]] || 'Bilinmiyor'} · ${formatIstanbul(row.updatedAt, 'datetime')}
                    </p>
                  </div>
                  <div class="row-actions">
                    <${LanguagePill} lang="TR" state=${row.state.tr} />
                    <${LanguagePill} lang="EN" state=${row.state.en} />
                  </div>
                </li>
              `)}
            </ul>
          </section>
        `}
    `}
  `;
}
