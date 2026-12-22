// /panel/medya/ — publisher | media | mentor | pm: the private photo library. Visibility,
// school consent reference and credit per photo, and where each photo is used. Previews are
// short-lived signed URLs; the database checks every change again (app.guard_media_update()).
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { apiFetch } from '../lib/api.js';
import { formatIstanbul } from '../lib/format.js';
import { MEDIA_COLUMNS as COLUMNS, uploadErrorMessage, uploadImage } from '../lib/media-upload.js';
import {
  CONSENT_REASON, LIVE_WARNING, VISIBILITY_LABELS, canApproveExternal, liveUsages, mediaErrorMessage,
  needsLiveWarning, visibilityOptions,
} from '../lib/media-rules.js';
import { Field, FormMessage } from '../components/field.js';
import { StatusPill } from '../components/status-pill.js';

const PREVIEW_SECONDS = 300;
const VERSION_LABELS = {
  draft: 'Taslak',
  in_review: 'İncelemede',
  changes_requested: 'Düzeltme istendi',
  approved: 'Onaylı',
  superseded: 'Eski sürüm',
};
const TONES = { team: 'off', review: 'warn', approved_external: 'ok' };

const articleHref = (row) => `/panel/haberler/${encodeURIComponent(row.article_id)}/`;

// A signed URL can expire while the page stays open: when the image fails to load, ask for a
// new URL once, then show the failed state.
function Preview({ asset }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    supabase.storage.from('media-private').createSignedUrl(asset.private_path, PREVIEW_SECONDS).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data?.signedUrl) setFailed(true);
      else setUrl(data.signedUrl);
    });
    return () => { alive = false; };
  }, [asset.private_path, attempt]);
  useEffect(() => { setAttempt(0); setFailed(false); setUrl(null); }, [asset.private_path]);
  function imageFailed() {
    if (attempt === 0) { setUrl(null); setAttempt(1); }
    else setFailed(true);
  }
  if (failed) return html`<p class="media-preview-missing">Önizleme açılamadı.</p>`;
  if (!url) return html`<p class="media-preview-missing" role="status">Önizleme yükleniyor…</p>`;
  return html`<img class="media-preview" src=${url} width=${asset.width} height=${asset.height} alt="" loading="lazy" decoding="async"
    onError=${imageFailed} />`;
}

function UsageList({ rows, titles }) {
  if (rows.length === 0) return html`<p class="row-meta">Henüz bir haberde kullanılmadı.</p>`;
  return html`
    <ul class="media-usage">
      ${rows.map((row) => html`
        <li class="media-usage-item">
          <a href=${articleHref(row)}>${titles[row.version_id] || row.slug}</a>
          <span class="row-meta">${row.lang.toUpperCase()} · ${VERSION_LABELS[row.version_status] || row.version_status}</span>
          ${row.is_live ? html`<${StatusPill} tone="ok">Yayında<//>` : html`<${StatusPill} tone="off">Yayında değil<//>`}
        </li>
      `)}
    </ul>
  `;
}

function LiveWarning({ rows, titles }) {
  return html`
    <div class="media-warning" role="alert">
      <p>${LIVE_WARNING}</p>
      <ul class="media-usage">
        ${rows.map((row) => html`<li><a href=${articleHref(row)}>${titles[row.version_id] || row.slug}</a> (${row.lang.toUpperCase()})</li>`)}
      </ul>
    </div>
  `;
}

function AssetCard({ asset, usage, titles, names, grants, onSaved }) {
  const [form, setForm] = useState({ visibility: asset.visibility, consentRef: asset.consent_ref || '', credit: asset.credit || '' });
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const id = `media-${asset.id}`;
  const options = visibilityOptions(grants, asset.visibility);
  const locked = options.some((option) => option.disabled);
  const consentLocked = asset.visibility === 'approved_external' && !canApproveExternal(grants);
  const live = liveUsages(usage, asset.id);
  // Before the change and for as long as a live article still names the photo.
  const warn = needsLiveWarning(asset.visibility, form.visibility, live)
    || (live.length > 0 && asset.visibility !== 'approved_external');
  const update = (key) => (value) => { setSuccess(null); setForm((current) => ({ ...current, [key]: value })); };

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const patch = { visibility: form.visibility, credit: form.credit.trim() || null };
    if (!consentLocked) patch.consent_ref = form.consentRef.trim() || null;
    const { data, error: failure } = await supabase.from('media_assets').update(patch).eq('id', asset.id).select(COLUMNS).single();
    setBusy(false);
    if (failure) { setError(mediaErrorMessage(failure)); return; }
    onSaved(data);
    if (live.length > 0 && asset.visibility === 'approved_external' && data.visibility !== 'approved_external') {
      try {
        await apiFetch('/api/panel/media-withdrawn', { method: 'POST', body: { assetId: asset.id } });
        setSuccess('Onay kaldırıldı. Site yeniden derleniyor; fotoğraf birkaç dakika içinde haberden kalkar.');
      } catch (refused) {
        setError(`Onay kaldırıldı ama fotoğraf hâlâ sitede olabilir. ${refused.message}`);
      }
      return;
    }
    setSuccess('Kaydedildi.');
  }

  return html`
    <li class="card media-card">
      <${Preview} asset=${asset} />
      <form class="stack media-form" aria-labelledby=${`${id}-title`} onSubmit=${save} noValidate>
        <div class="row-main">
          <p class="row-title" id=${`${id}-title`}>
            Görsel ${asset.width} × ${asset.height}
            ${' '}<${StatusPill} tone=${TONES[asset.visibility]}>${VISIBILITY_LABELS[asset.visibility]}<//>
          </p>
          <p class="row-meta">
            Yükleyen: ${names[asset.uploaded_by] || 'Bilinmiyor'} · ${formatIstanbul(asset.created_at, 'datetime')}
          </p>
          ${asset.visibility === 'approved_external' && asset.consent_approved_at && html`
            <p class="row-meta">
              Onaylayan: ${names[asset.consent_approved_by] || 'Bilinmiyor'} · ${formatIstanbul(asset.consent_approved_at, 'datetime')}
            </p>
          `}
        </div>
        <div class="field">
          <label class="field-label" for=${`${id}-visibility`}>Görünürlük</label>
          <select class="field-input" id=${`${id}-visibility`} value=${form.visibility}
            aria-describedby=${locked ? `${id}-visibility-hint` : undefined}
            onChange=${(event) => update('visibility')(event.currentTarget.value)}>
            ${options.map((option) => html`
              <option value=${option.value} disabled=${option.disabled}>${option.label}</option>
            `)}
          </select>
          ${locked && html`<p class="field-hint" id=${`${id}-visibility-hint`}>${CONSENT_REASON}</p>`}
        </div>
        <${Field} id=${`${id}-consent`} label="Okul onay kaydı (referans)" autocomplete="off" maxLength=${120}
          hint=${consentLocked ? CONSENT_REASON : 'Belgeyi yüklemeyin; yalnız okul kaydının numarasını yazın.'}
          readOnly=${consentLocked} value=${form.consentRef} onInput=${update('consentRef')} />
        <${Field} id=${`${id}-credit`} label="Görsel kaynağı" autocomplete="off" maxLength=${200}
          value=${form.credit} onInput=${update('credit')} />
        ${warn && html`<${LiveWarning} rows=${live} titles=${titles} />`}
        <${FormMessage} error=${error} success=${success} />
        <button type="submit" class="button button-primary media-save" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
          Kaydet
        </button>
      </form>
      <section class="media-usage-block" aria-labelledby=${`${id}-usage`}>
        <h3 class="media-usage-title" id=${`${id}-usage`}>Kullanıldığı yerler</h3>
        <${UsageList} rows=${usage.filter((row) => row.asset_id === asset.id)} titles=${titles} />
      </section>
    </li>
  `;
}

function Upload({ profile, onUploaded }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function upload(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      onUploaded(await uploadImage(file, profile.id));
    } catch (failure) {
      setError(uploadErrorMessage(failure));
    }
    input.value = '';
    setBusy(false);
  }

  return html`
    <section class="card stack" aria-labelledby="media-upload-heading">
      <h2 class="card-title" id="media-upload-heading">Görsel yükle</h2>
      <div class="field">
        <label class="field-label" for="media-upload">Görsel seçin</label>
        <input class="field-input" id="media-upload" type="file" accept="image/webp,image/jpeg,image/png"
          aria-describedby="media-upload-hint" disabled=${busy} onChange=${upload} />
        <p class="field-hint" id="media-upload-hint">
          Görsel en fazla 1600 piksele küçültülür ve konum bilgisi silinir. Yeni görseller "Yalnız ekip" olarak eklenir.
        </p>
      </div>
      ${busy && html`<p class="sr-status" role="status">Görsel hazırlanıyor…</p>`}
      <${FormMessage} error=${error} />
    </section>
  `;
}

export function MediaScreen({ profile }) {
  const [assets, setAssets] = useState(null);
  const [usage, setUsage] = useState([]);
  const [titles, setTitles] = useState({});
  const [names, setNames] = useState({});
  const [loadError, setLoadError] = useState(null);
  const canUpload = profile.grants.includes('publisher');

  useEffect(() => {
    Promise.all([
      supabase.from('media_assets').select(COLUMNS).order('created_at', { ascending: false }),
      supabase.from('media_usage').select('asset_id, article_id, slug, lang, version_id, version_status, is_live'),
      supabase.rpc('member_directory'),
    ]).then(async ([media, used, directory]) => {
      const failure = media.error || used.error || directory.error;
      if (failure) { setLoadError('Görseller okunamadı. Sayfayı yenileyip tekrar deneyin.'); return; }
      setNames(Object.fromEntries((directory.data || []).map((member) => [member.id, member.display_name])));
      setUsage(used.data || []);
      setAssets(media.data || []);
      const ids = [...new Set((used.data || []).map((row) => row.version_id))];
      if (ids.length > 0) {
        const { data } = await supabase.from('article_versions').select('id, title').in('id', ids);
        setTitles(Object.fromEntries((data || []).filter((row) => row.title).map((row) => [row.id, row.title])));
      }
    });
  }, []);

  const saved = (updated) => setAssets((list) => list.map((item) => (item.id === updated.id ? updated : item)));

  return html`
    <header class="screen-heading">
      <h1 class="screen-title" tabindex="-1">Medya</h1>
    </header>
    ${loadError && html`<p class="form-message is-error" role="alert">${loadError}</p>`}
    ${canUpload && html`<${Upload} profile=${profile} onUploaded=${(asset) => setAssets((list) => [asset, ...(list || [])])} />`}
    ${assets === null && !loadError && html`<p class="card-text muted" role="status">Görseller yükleniyor…</p>`}
    ${assets && assets.length === 0 && html`<section class="card"><p class="card-text muted">Henüz görsel yok.</p></section>`}
    ${assets && assets.length > 0 && html`
      <ul class="media-list">
        ${assets.map((asset) => html`
          <${AssetCard} key=${asset.id} asset=${asset}
            usage=${usage} titles=${titles} names=${names} grants=${profile.grants} onSaved=${saved} />
        `)}
      </ul>
    `}
  `;
}
