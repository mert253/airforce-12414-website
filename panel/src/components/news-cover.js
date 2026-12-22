// Cover photo of a version: upload a new one (shrunk, EXIF removed, "Yalnız ekip") or pick one
// from the library, plus its alternative text. Shows whether the photo may be published.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { MEDIA_COLUMNS, uploadErrorMessage, uploadImage } from '../lib/media-upload.js';
import { VISIBILITY_LABELS } from '../lib/media-rules.js';
import { COVER_NOT_APPROVED } from '../lib/article-state.js';
import { formatIstanbul } from '../lib/format.js';
import { Field, FormMessage } from './field.js';
import { StatusPill } from './status-pill.js';

const TONES = { team: 'off', review: 'warn', approved_external: 'ok' };
const SIGNED_SECONDS = 600;
const LIBRARY_PAGE = 24;

// The cover row and a short-lived signed URL for it (the bucket is private).
export function useCover(assetId) {
  const [cover, setCover] = useState(null);
  useEffect(() => {
    let alive = true;
    setCover(null);
    if (!assetId) return undefined;
    (async () => {
      const { data: asset } = await supabase.from('media_assets').select(MEDIA_COLUMNS).eq('id', assetId).maybeSingle();
      if (!alive || !asset) return;
      const { data: signed } = await supabase.storage.from('media-private').createSignedUrl(asset.private_path, SIGNED_SECONDS);
      if (alive) setCover({ ...asset, url: signed?.signedUrl || '' });
    })();
    return () => { alive = false; };
  }, [assetId]);
  return cover;
}

export function CoverSummary({ cover }) {
  if (!cover) return null;
  return html`
    <div class="news-cover">
      ${cover.url && html`<img class="media-preview" src=${cover.url} width=${cover.width} height=${cover.height} alt="" />`}
      <p class="row-meta">
        <${StatusPill} tone=${TONES[cover.visibility]}>${VISIBILITY_LABELS[cover.visibility]}<//>
        ${cover.credit ? ` Kaynak: ${cover.credit}` : ''}
      </p>
      ${cover.visibility !== 'approved_external' && html`<p class="media-warning" role="note">${COVER_NOT_APPROVED}</p>`}
    </div>
  `;
}

export function CoverField({ idPrefix, profile, assetId, alt, cover, onChange }) {
  const [library, setLibrary] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [credit, setCredit] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Thumbnails, newest first, one page at a time; the bucket is private, so each gets a signed URL.
  async function openLibrary() {
    setLoading(true);
    setError(null);
    const from = library?.length || 0;
    const { data, error: failure } = await supabase.from('media_assets')
      .select('id, private_path, width, height, visibility, created_at').order('created_at', { ascending: false }).order('id')
      .range(from, from + LIBRARY_PAGE - 1);
    if (failure) { setError('Görseller okunamadı. Tekrar deneyin.'); setLoading(false); return; }
    const signed = data.length === 0 ? { data: [] }
      : await supabase.storage.from('media-private').createSignedUrls(data.map((asset) => asset.private_path), SIGNED_SECONDS);
    const urls = new Map((signed.data || []).map((item) => [item.path, item.signedUrl]));
    setLibrary([...(library || []), ...data.map((asset) => ({ ...asset, url: urls.get(asset.private_path) || '' }))]);
    setMore(data.length === LIBRARY_PAGE);
    setLoading(false);
  }

  async function upload(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const asset = await uploadImage(file, profile.id, { credit: credit.trim() || null });
      onChange({ cover_asset_id: asset.id });
      setCredit('');
    } catch (failure) {
      setError(uploadErrorMessage(failure));
    }
    input.value = '';
    setBusy(false);
  }

  return html`
    <fieldset class="choice-group news-cover-field">
      <legend class="field-label">Kapak</legend>
      <${CoverSummary} cover=${cover} />
      ${assetId && html`
        <button type="button" class="button-text" onClick=${() => onChange({ cover_asset_id: null })}>Kapağı kaldır</button>
      `}
      <${Field} id=${`${idPrefix}-credit`} label="Görsel kaynağı" autocomplete="off" maxLength=${200}
        hint="Yeni yüklenen görsele kaydedilir." value=${credit} onInput=${setCredit} />
      <div class="field">
        <label class="field-label" for=${`${idPrefix}-upload`}>Kapak görseli yükle</label>
        <input class="field-input" id=${`${idPrefix}-upload`} type="file" accept="image/webp,image/jpeg,image/png"
          disabled=${busy} onChange=${upload} />
      </div>
      ${busy && html`<p class="sr-status" role="status">Görsel hazırlanıyor…</p>`}
      ${library && library.length === 0 && html`<p class="field-hint">Kayıtlı görsel yok.</p>`}
      ${library && library.length > 0 && html`
        <ul class="cover-library" aria-label="Kayıtlı görseller">
          ${library.map((asset) => html`
            <li key=${asset.id}>
              <button type="button" class="cover-choice" aria-pressed=${asset.id === assetId ? 'true' : 'false'}
                onClick=${() => onChange({ cover_asset_id: asset.id })}>
                <img src=${asset.url} alt="" width=${asset.width} height=${asset.height} loading="lazy" decoding="async" />
                <span>${formatIstanbul(asset.created_at, 'date')}</span>
                <span>${VISIBILITY_LABELS[asset.visibility]}</span>
              </button>
            </li>
          `)}
        </ul>`}
      ${(library === null || more) && html`
        <button type="button" class="button button-secondary news-cover-library" disabled=${loading} onClick=${openLibrary}>
          ${library === null ? 'Kayıtlı görsellerden seç' : 'Daha eski görseller'}
        </button>`}
      ${assetId && html`
        <${Field} id=${`${idPrefix}-alt`} label="Kapak alternatif metni" autocomplete="off" maxLength=${300}
          hint="Görseli göremeyen okur için ne gösterdiğini bir cümleyle yazın." value=${alt}
          onInput=${(value) => onChange({ cover_alt: value })} />
      `}
      <${FormMessage} error=${error} />
    </fieldset>
  `;
}
