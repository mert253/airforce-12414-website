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
  const [credit, setCredit] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function openLibrary() {
    const { data, error: failure } = await supabase.from('media_assets')
      .select('id, width, height, visibility, created_at').order('created_at', { ascending: false }).limit(100);
    if (failure) setError('Görseller okunamadı.');
    else setLibrary(data || []);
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
      ${library === null
        ? html`<button type="button" class="button button-secondary news-cover-library" onClick=${openLibrary}>Kayıtlı görsellerden seç</button>`
        : html`
          <div class="field">
            <label class="field-label" for=${`${idPrefix}-pick`}>Kayıtlı görsel</label>
            <select class="field-input" id=${`${idPrefix}-pick`} value=${assetId || ''}
              onChange=${(event) => onChange({ cover_asset_id: event.currentTarget.value || null })}>
              <option value="">Kapak yok</option>
              ${library.map((asset) => html`
                <option value=${asset.id}>
                  ${asset.width} × ${asset.height} · ${VISIBILITY_LABELS[asset.visibility]} · ${formatIstanbul(asset.created_at, 'date')}
                </option>
              `)}
            </select>
          </div>
        `}
      ${assetId && html`
        <${Field} id=${`${idPrefix}-alt`} label="Kapak alternatif metni" autocomplete="off" maxLength=${300}
          hint="Görseli göremeyen okur için ne gösterdiğini bir cümleyle yazın." value=${alt}
          onInput=${(value) => onChange({ cover_alt: value })} />
      `}
      <${FormMessage} error=${error} />
    </fieldset>
  `;
}
