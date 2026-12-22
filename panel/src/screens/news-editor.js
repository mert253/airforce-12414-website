// /panel/haberler/<id>/ — one article: category, a TR and an EN tab, each with its own version.
// Drafts save themselves (createAutosave) with optimistic locking on lock_version: a save that
// matches no row means someone else saved first, and the user's text is never overwritten.
// Approved or live versions are read-only; "Düzeltme taslağı aç" starts a new draft from them.
import { html } from 'htm/preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { createAutosave } from '../lib/autosave.js';
import {
  FIELD_LABELS, approveBlockers, missingFields, newsErrorMessage, openVersion, previewItem, shownVersion, statusLabel,
} from '../lib/article-state.js';
import { formatIstanbul } from '../lib/format.js';
import { takeSkipped } from '../lib/notes-picker.js';
import { Field, FormMessage } from '../components/field.js';
import { StatusPill } from '../components/status-pill.js';
import { CoverField, CoverSummary, useCover } from '../components/news-cover.js';
import { NewsPreview } from '../components/news-preview.js';
import { PublishCard, VersionHistory } from '../components/publish-card.js';

const CATEGORIES = ['Takımdan', 'Özel Günler', 'FRC Gelişmeleri', 'Teknik'];
const LANGS = [['tr', 'TR', 'Türkçe'], ['en', 'EN', 'İngilizce']];
const CONTENT = ['title', 'summary', 'paragraphs', 'publish_date', 'cover_asset_id', 'cover_alt', 'source_url'];
const VERSION_COLUMNS = 'id, article_id, lang, number, status, title, summary, paragraphs, publish_date, cover_asset_id, '
  + 'cover_alt, source_url, review_note, author_id, reviewed_by, reviewed_at, based_on, lock_version, updated_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFLICT = 'Bu taslak başka bir yerde değişti. Metniniz kaybolmadı.';
const STATUS_TONES = { draft: 'neutral', in_review: 'warn', changes_requested: 'warn', approved: 'ok', superseded: 'off' };
const SAVE_TEXT = {
  idle: 'Kaydedilmemiş değişiklik var',
  saving: 'Kaydediliyor…',
  saved: 'Kaydedildi',
  error: 'Kaydedilemedi. Bağlantınızı kontrol edin; metniniz bu sayfada duruyor.',
};

const pick = (version) => Object.fromEntries(CONTENT.map((key) => [key, version[key] ?? (key === 'paragraphs' ? [] : key.endsWith('_id') || key === 'publish_date' || key === 'source_url' ? null : '')]));
const has = (profile, ...grants) => grants.some((grant) => profile.grants.includes(grant));

// UPDATE … WHERE id AND lock_version: zero rows back means someone else saved first.
async function lockedUpdate(id, lockVersion, patch) {
  const { data, error } = await supabase.from('article_versions')
    .update(patch).eq('id', id).eq('lock_version', lockVersion).select('lock_version');
  if (error) throw error;
  if (!data || data.length === 0) return { conflict: true };
  return { lockVersion: data[0].lock_version };
}

function textOf(fields) {
  return [fields.title, fields.summary, ...(fields.paragraphs || []), fields.source_url].filter(Boolean).join('\n\n');
}

function Conflict({ fields, onReload }) {
  const [copied, setCopied] = useState(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(textOf(fields));
      setCopied('Metniniz panoya kopyalandı.');
    } catch {
      setCopied('Kopyalanamadı. Metni alanlardan elle seçip kopyalayın.');
    }
  }
  return html`
    <div class="news-conflict" role="alert">
      <p>${CONFLICT}</p>
      <div class="row-actions">
        <button type="button" class="button button-primary" onClick=${onReload}>Son sürümü aç</button>
        <button type="button" class="button button-secondary" onClick=${copy}>Benim metnimi kopyala</button>
      </div>
      ${copied && html`<p class="sr-status" role="status">${copied}</p>`}
    </div>
  `;
}

function Paragraphs({ idPrefix, paragraphs, onChange }) {
  // Each paragraph keeps its own key, so moving or deleting one takes its cursor and height along.
  const next = useRef(0);
  const keys = useRef([]);
  while (keys.current.length < paragraphs.length) keys.current.push((next.current += 1));
  keys.current.length = paragraphs.length;
  const set = (list) => onChange(list);
  const moved = (list, index, step) => {
    const copy = [...list];
    const [item] = copy.splice(index, 1);
    copy.splice(index + step, 0, item);
    return copy;
  };
  const move = (index, step) => {
    keys.current = moved(keys.current, index, step);
    set(moved(paragraphs, index, step));
  };
  const remove = (index) => {
    keys.current = keys.current.filter((_, i) => i !== index);
    set(paragraphs.filter((_, i) => i !== index));
  };
  return html`
    <fieldset class="choice-group news-paragraphs">
      <legend class="field-label">Paragraflar</legend>
      ${paragraphs.map((text, index) => html`
        <div class="field news-paragraph" key=${keys.current[index]}>
          <label class="field-label" for=${`${idPrefix}-p${index}`}>Paragraf ${index + 1}</label>
          <textarea class="field-input news-textarea" id=${`${idPrefix}-p${index}`} rows="5" value=${text}
            onInput=${(event) => set(paragraphs.map((item, i) => (i === index ? event.currentTarget.value : item)))}></textarea>
          <div class="row-actions">
            <button type="button" class="button button-ghost" disabled=${index === 0} onClick=${() => move(index, -1)}
              aria-label=${`${index + 1}. paragrafı yukarı taşı`}>Yukarı</button>
            <button type="button" class="button button-ghost" disabled=${index === paragraphs.length - 1} onClick=${() => move(index, 1)}
              aria-label=${`${index + 1}. paragrafı aşağı taşı`}>Aşağı</button>
            <button type="button" class="button button-ghost" onClick=${() => remove(index)}
              aria-label=${`${index + 1}. paragrafı sil`}>Sil</button>
          </div>
        </div>
      `)}
      <button type="button" class="button button-secondary news-add" onClick=${() => set([...paragraphs, ''])}>Paragraf ekle</button>
    </fieldset>
  `;
}

function TextArea({ id, label, value, onInput, rows = 3, hint }) {
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <textarea class="field-input news-textarea" id=${id} rows=${rows} value=${value}
        aria-describedby=${hint ? `${id}-hint` : undefined}
        onInput=${(event) => onInput(event.currentTarget.value)}></textarea>
      ${hint && html`<p class="field-hint" id=${`${id}-hint`}>${hint}</p>`}
    </div>
  `;
}

function MissingList({ missing }) {
  if (missing.length === 0) return html`<p class="row-meta">Zorunlu alanların hepsi dolu.</p>`;
  return html`<p class="row-meta">Eksik: ${missing.map((field) => FIELD_LABELS[field]).join(', ')}</p>`;
}

// An editable draft (draft or changes_requested) of the current member.
function DraftForm({ article, version, profile, onReload, onFields }) {
  const [fields, setFields] = useState(() => pick(version));
  const autosave = useMemo(() => createAutosave({
    lockVersion: version.lock_version,
    save: (patch, lockVersion) => lockedUpdate(version.id, lockVersion, patch),
  }), [version.id]); // a reload of the other language must not reset this draft
  const [saveState, setSaveState] = useState(autosave.state);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const cover = useCover(fields.cover_asset_id);
  const prefix = `news-${version.lang}`;
  const missing = missingFields(fields);

  useEffect(() => autosave.subscribe(setSaveState), [autosave]);
  useEffect(() => { onFields(fields); }, [fields]);
  // Leaving the screen or the tab sends what is pending.
  useEffect(() => {
    const leave = () => { if (document.visibilityState === 'hidden') autosave.flush(); };
    // Closing the tab before the save has finished asks first.
    const warn = (event) => {
      if (Object.keys(autosave.pending).length === 0 && autosave.state !== 'saving') return;
      autosave.flush();
      event.preventDefault();
    };
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('beforeunload', warn);
      autosave.flush();
    };
  }, [autosave]);

  function change(patch) {
    setFields((current) => ({ ...current, ...patch }));
    autosave.schedule(patch);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    await autosave.flush();
    if (autosave.state === 'conflict' || autosave.state === 'error') { setBusy(false); return; }
    try {
      const result = await lockedUpdate(version.id, autosave.lockVersion, { status: 'in_review' });
      if (result.conflict) { setError(CONFLICT); setBusy(false); return; }
      onReload();
    } catch (failure) {
      setError(newsErrorMessage(failure));
      setBusy(false);
    }
  }

  const item = previewItem(article, fields, cover);
  return html`
    <div class="news-layout">
      <section class="card stack" aria-label=${`${version.lang.toUpperCase()} taslağı`}>
        <div class="news-version-bar">
          <${StatusPill} tone=${STATUS_TONES[version.status]}>${statusLabel(version.status)}<//>
          <p class=${`news-save is-${saveState}`} role="status">${saveState === 'idle' && Object.keys(autosave.pending).length === 0 ? '' : SAVE_TEXT[saveState] || ''}</p>
        </div>
        ${version.status === 'changes_requested' && version.review_note && html`
          <div class="news-note"><p class="field-label">Düzeltme notu</p><p>${version.review_note}</p></div>
        `}
        ${saveState === 'conflict' && html`<${Conflict} fields=${fields} onReload=${onReload} />`}
        <${Field} id=${`${prefix}-title`} label="Başlık" autocomplete="off" maxLength=${160} value=${fields.title}
          onInput=${(value) => change({ title: value })} />
        <${TextArea} id=${`${prefix}-summary`} label="Özet" value=${fields.summary}
          hint="Listede ve paylaşımlarda görünen bir iki cümle." onInput=${(value) => change({ summary: value })} />
        <${Field} id=${`${prefix}-date`} label="Yayın tarihi" type="date" value=${fields.publish_date || ''}
          onInput=${(value) => change({ publish_date: value || null })} />
        <${Paragraphs} idPrefix=${prefix} paragraphs=${fields.paragraphs} onChange=${(list) => change({ paragraphs: list })} />
        <${CoverField} idPrefix=${prefix} profile=${profile} assetId=${fields.cover_asset_id} alt=${fields.cover_alt}
          cover=${cover} onChange=${change} />
        <${Field} id=${`${prefix}-source`} label="Kaynak bağlantısı" type="url" autocomplete="off" maxLength=${500}
          hint="İsteğe bağlı; haberin dayandığı sayfa." value=${fields.source_url || ''}
          onInput=${(value) => change({ source_url: value.trim() || null })} />
        <${MissingList} missing=${missing} />
        <${FormMessage} error=${error} />
        <div class="row-actions">
          <button type="button" class="button button-primary" disabled=${busy || missing.length > 0 || saveState === 'conflict'}
            aria-describedby=${`${prefix}-submit-hint`} onClick=${submit}>İncelemeye gönder</button>
        </div>
        <p class="field-hint" id=${`${prefix}-submit-hint`}>
          ${missing.length > 0 ? 'Göndermek için eksik alanları doldurun.' : 'Gönderdikten sonra yayın sorumlusu inceler.'}
        </p>
      </section>
      <${NewsPreview} lang=${version.lang} item=${item} />
    </div>
  `;
}

// A version shown read-only: in review, approved, live, superseded, or someone else's draft.
function VersionView({ article, version, isLive, hasOpen, profile, onReload }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const cover = useCover(version.cover_asset_id);
  const publisher = has(profile, 'publisher');
  const writer = has(profile, 'author', 'publisher');
  const blockers = approveBlockers(version, cover);
  const prefix = `news-${version.lang}`;

  async function act(run) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await run();
      if (result?.conflict) { setError('Bu sürüm başka bir yerde değişti. Son sürümü açmak için sayfayı yenileyin.'); setBusy(false); return; }
      onReload();
    } catch (failure) {
      setError(newsErrorMessage(failure));
      setBusy(false);
    }
  }

  const requestChanges = () => {
    if (!note.trim()) { setError('Düzeltme isterken bir not yazın.'); return; }
    act(() => lockedUpdate(version.id, version.lock_version, { status: 'changes_requested', review_note: note.trim() }));
  };
  const approve = () => act(() => lockedUpdate(version.id, version.lock_version, { status: 'approved' }));
  const revise = () => act(async () => {
    const { error: failure } = await supabase.rpc('start_revision', { p_version: version.id });
    if (failure) throw failure;
  });

  return html`
    <div class="news-layout">
      <section class="card stack" aria-label=${`${version.lang.toUpperCase()} sürümü`}>
        <div class="news-version-bar">
          <${StatusPill} tone=${STATUS_TONES[version.status]}>${statusLabel(version.status)}<//>
          ${isLive && html`<${StatusPill} tone="ok">Yayında<//>`}
          <p class="row-meta">Sürüm ${version.number} · ${formatIstanbul(version.updated_at, 'datetime')}</p>
        </div>
        <p class="row-meta">Bu sürüm salt okunur.</p>
        <dl class="news-readonly">
          <dt>Başlık</dt><dd>${version.title || '—'}</dd>
          <dt>Özet</dt><dd>${version.summary || '—'}</dd>
          <dt>Yayın tarihi</dt><dd>${version.publish_date ? formatIstanbul(`${version.publish_date}T12:00:00Z`, 'date') : '—'}</dd>
          <dt>Paragraflar</dt>
          <dd>${(version.paragraphs || []).filter((p) => p.trim()).map((p) => html`<p>${p}</p>`)}</dd>
          ${version.source_url && html`<dt>Kaynak bağlantısı</dt><dd>${version.source_url}</dd>`}
          ${version.cover_asset_id && html`<dt>Kapak</dt><dd><${CoverSummary} cover=${cover} /><p>${version.cover_alt}</p></dd>`}
        </dl>
        ${version.review_note && html`<div class="news-note"><p class="field-label">Düzeltme notu</p><p>${version.review_note}</p></div>`}
        <${FormMessage} error=${error} />
        ${version.status === 'in_review' && publisher && html`
          <${TextArea} id=${`${prefix}-note`} label="Düzeltme notu" value=${note} onInput=${setNote}
            hint="Düzeltme isterken zorunlu; yazar bu notu görür." />
          <div class="row-actions">
            <button type="button" class="button button-secondary" disabled=${busy} onClick=${requestChanges}>Düzeltme iste</button>
            <button type="button" class="button button-primary" disabled=${busy || blockers.length > 0}
              aria-describedby=${blockers.length ? `${prefix}-approve-why` : undefined} onClick=${approve}>Onayla</button>
          </div>
          ${blockers.length > 0 && html`<div class="field-hint" id=${`${prefix}-approve-why`}>${blockers.map((text) => html`<p>${text}</p>`)}</div>`}
        `}
        ${version.status === 'in_review' && !publisher && html`<p class="row-meta">Yayın sorumlusunun incelemesini bekliyor.</p>`}
        ${writer && !hasOpen && (version.status === 'approved' || isLive) && html`
          <div class="row-actions">
            <button type="button" class="button button-primary" disabled=${busy} onClick=${revise}>Düzeltme taslağı aç</button>
          </div>
        `}
      </section>
      <${NewsPreview} lang=${version.lang} item=${previewItem(article, version, cover)} />
    </div>
  `;
}

function EmptyLanguage({ article, lang, label, profile, onReload }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    const { error: failure } = await supabase.from('article_versions').insert({ article_id: article.id, lang, author_id: profile.id });
    if (failure) { setError(newsErrorMessage(failure)); setBusy(false); return; }
    onReload();
  }
  return html`
    <section class="card stack">
      <p class="card-text">Bu haberin ${label} sürümü henüz yok.</p>
      ${has(profile, 'author', 'publisher') && html`
        <button type="button" class="button button-primary news-start" disabled=${busy} onClick=${start}>${label} taslağı başlat</button>
      `}
      <${FormMessage} error=${error} />
    </section>
  `;
}

function CategoryField({ article, canEdit, locked, onSaved }) {
  const [error, setError] = useState(null);
  async function save(value) {
    setError(null);
    const { error: failure } = await supabase.from('articles').update({ category: value }).eq('id', article.id);
    if (failure) setError(newsErrorMessage(failure));
    else onSaved(value);
  }
  return html`
    <div class="field news-category">
      <label class="field-label" for="news-category-field">Kategori</label>
      <select class="field-input" id="news-category-field" value=${article.category} disabled=${!canEdit || locked}
        aria-describedby=${locked ? 'news-category-hint' : undefined}
        onChange=${(event) => save(event.currentTarget.value)}>
        ${CATEGORIES.map((name) => html`<option value=${name}>${name}</option>`)}
      </select>
      ${locked && html`<p class="field-hint" id="news-category-hint">Yayındaki haberin kategorisini yalnız yayın sorumlusu değiştirebilir.</p>`}
      <${FormMessage} error=${error} />
    </div>
  `;
}

export function NewsEditorScreen({ params, profile }) {
  const id = params?.id;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState('tr');
  // Bumped only for the language whose form must start over (conflict reload, status change,
  // new draft). Both tab panels stay mounted, so switching tabs never resets a draft form.
  const [generations, setGenerations] = useState({ tr: 0, en: 0 });
  const [liveFields, setLiveFields] = useState({});
  // Notes a "Haftalık notlardan" draft left out (no outward text); read once, kept while this editor is open.
  const [skippedNotes] = useState(() => takeSkipped(globalThis.sessionStorage, id));

  async function load(lang) {
    if (!UUID.test(id || '')) { setLoadError('Haber bulunamadı.'); return; }
    const [article, versions, live, requests, audit, directory] = await Promise.all([
      supabase.from('articles').select('id, slug, category, created_by, created_at').eq('id', id).maybeSingle(),
      supabase.from('article_versions').select(VERSION_COLUMNS).eq('article_id', id).order('number', { ascending: false }),
      supabase.from('desired_live').select('lang, version_id').eq('article_id', id),
      supabase.from('publish_requests').select('id, kind, lang, version_id, status, error, created_at')
        .eq('article_id', id).order('id', { ascending: false }).limit(20),
      // Readable by publisher and admin only (RLS); everyone else gets no rows.
      supabase.from('audit_log').select('id, actor, action, details, at')
        .eq('target_type', 'article').eq('target_id', id).order('id', { ascending: false }).limit(50),
      supabase.rpc('member_directory'),
    ]);
    if (article.error || versions.error) { setLoadError('Haber okunamadı. Sayfayı yenileyip tekrar deneyin.'); return; }
    if (!article.data) { setLoadError('Haber bulunamadı.'); return; }
    const liveIds = Object.fromEntries((live.error ? [] : live.data || []).map((row) => [row.lang, row.version_id]));
    const requestRows = requests.error ? [] : requests.data || [];
    setData({
      article: article.data,
      versions: versions.data || [],
      live: liveIds,
      latestRequest: { tr: requestRows.find((row) => row.lang === 'tr') || null, en: requestRows.find((row) => row.lang === 'en') || null },
      audit: audit.error ? [] : audit.data || [],
      names: Object.fromEntries((directory.data || []).map((member) => [member.id, member.display_name])),
    });
    if (lang) setGenerations((value) => ({ ...value, [lang]: value[lang] + 1 }));
    setLoadError(null);
  }

  useEffect(() => { setData(null); setLiveFields({}); load(); }, [id]);

  if (loadError) {
    return html`
      <header class="screen-heading"><h1 class="screen-title" tabindex="-1">Haber</h1></header>
      <p class="form-message is-error" role="alert">${loadError}</p>
      <p class="card-text"><a href="/panel/haberler/">Haberlere dön</a></p>
    `;
  }
  if (!data) return html`<p class="card-text muted" role="status">Haber yükleniyor…</p>`;

  const { article } = data;
  const canEditArticle = has(profile, 'publisher') || (has(profile, 'author') && article.created_by === profile.id);
  const perLang = Object.fromEntries(LANGS.map(([lang]) => {
    const versions = data.versions.filter((version) => version.lang === lang);
    const version = shownVersion(versions, data.live[lang]);
    const editable = version && ['draft', 'changes_requested'].includes(version.status)
      && (has(profile, 'publisher') || (has(profile, 'author') && version.author_id === profile.id));
    const fields = editable && liveFields[lang] ? liveFields[lang] : version;
    return [lang, { versions, version, editable, missing: version ? missingFields(fields).length : null }];
  }));
  const heading = (perLang.tr.editable && liveFields.tr?.title) || perLang.tr.version?.title || perLang.en.version?.title || article.slug;

  function onKey(event) {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const next = tab === 'tr' ? 'en' : 'tr';
    setTab(next);
    document.getElementById(`news-tab-${next}`)?.focus();
  }

  function panel([lang, , long]) {
    const current = perLang[lang];
    const reload = () => load(lang);
    const key = current.version ? `${current.version.id}:${generations[lang]}` : null;
    const keep = (fields) => setLiveFields((value) => (value[lang] === fields ? value : { ...value, [lang]: fields }));
    return html`
      <div class="news-panel" role="tabpanel" id=${`news-panel-${lang}`} aria-labelledby=${`news-tab-${lang}`}
        hidden=${tab !== lang}>
        ${!current.version && html`<${EmptyLanguage} article=${article} lang=${lang} label=${long}
          profile=${profile} onReload=${reload} />`}
        ${current.version && current.editable && html`
          <${DraftForm} key=${key} article=${article} version=${current.version}
            profile=${profile} onReload=${reload} onFields=${keep} />
        `}
        ${current.version && !current.editable && html`
          <${VersionView} key=${key} article=${article} version=${current.version}
            isLive=${data.live[lang] === current.version.id} hasOpen=${Boolean(openVersion(current.versions))}
            profile=${profile} onReload=${reload} />
        `}
        ${has(profile, 'publisher') && html`
          <${PublishCard} article=${article} lang=${lang} versions=${current.versions} live=${data.live}
            latestRequest=${data.latestRequest[lang]} onSettled=${() => load()} />
        `}
        <${VersionHistory} lang=${lang} versions=${current.versions} audit=${data.audit} names=${data.names} />
      </div>
    `;
  }

  return html`
    <header class="screen-heading">
      <p class="screen-kicker"><a href="/panel/haberler/">Haberler</a></p>
      <h1 class="screen-title" tabindex="-1">${heading}</h1>
      <p class="row-meta">Adres: /gunluk/${article.slug}/</p>
    </header>
    ${skippedNotes.length > 0 && html`
      <section class="card" role="status" aria-labelledby="skipped-notes">
        <h2 class="card-title" id="skipped-notes">Bazı notlar taslağa alınmadı</h2>
        <p class="card-text">Dış metni olmadığı için şu notlar kullanılmadı: ${skippedNotes.join(', ')}.</p>
      </section>`}
    <section class="card news-article-bar">
      <${CategoryField} article=${article} canEdit=${canEditArticle}
        locked=${canEditArticle && !has(profile, 'publisher') && Object.values(data.live).some(Boolean)}
        onSaved=${(category) => setData((value) => ({ ...value, article: { ...value.article, category } }))} />
    </section>
    <div class="news-tabs" role="tablist" aria-label="Dil" onKeyDown=${onKey}>
      ${LANGS.map(([lang, label]) => html`
        <button type="button" role="tab" class="news-tab" id=${`news-tab-${lang}`} aria-controls=${`news-panel-${lang}`}
          aria-selected=${tab === lang ? 'true' : 'false'} tabindex=${tab === lang ? 0 : -1} onClick=${() => setTab(lang)}>
          ${label}
          <span class="news-tab-count">
            ${perLang[lang].version ? (perLang[lang].missing ? `${perLang[lang].missing} eksik` : 'tam') : 'yok'}
          </span>
        </button>
      `)}
    </div>
    ${LANGS.map(panel)}
  `;
}
