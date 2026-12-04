// "Haftalık notlardan" in the new-article screen: the last four weeks' notes, showing ONLY the
// outward text. The query selects `id, subteam, week_start, public_excerpt, image_asset_id`; the inner
// fields (done, next, needs_help) are never loaded. "Taslak oluştur" calls
// public.create_article_from_notes, which copies public excerpts and an approved external image only.
// A note that was already used in a draft shows a warning but can be used again.
import { html } from 'htm/preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { errorText } from '../lib/directory.js';
import { isValidSlug, slugify } from '../lib/slug.js';
import { draftTitle, filterRows, pickerRows, rememberSkipped, selectableIds, selectionSummary, usageTitles, usageWarning } from '../lib/notes-picker.js';
import { recentWeeks, weekLabel } from '../lib/weeks.js';
import { Field, FormMessage } from '../components/field.js';
import { SelectField } from '../components/form-controls.js';

async function loadNotes(weeks) {
  const notes = await supabase.from('weekly_notes')
    .select('id, subteam, week_start, public_excerpt, image_asset_id')
    .gte('week_start', weeks.at(-1)).order('week_start', { ascending: false }).limit(200);
  if (notes.error) throw notes.error;
  const ids = notes.data.map((note) => note.id);
  if (ids.length === 0) return { notes: [], usages: [] };
  const usages = await supabase.from('note_usages').select('note_id, article_id').in('note_id', ids);
  if (usages.error) throw usages.error;
  const articleIds = [...new Set(usages.data.map((usage) => usage.article_id))];
  if (articleIds.length === 0) return { notes: notes.data, usages: [] };
  const [articles, versions] = await Promise.all([
    supabase.from('articles').select('id, slug').in('id', articleIds),
    supabase.from('article_versions').select('article_id, lang, number, title').in('article_id', articleIds).eq('lang', 'tr'),
  ]);
  if (articles.error) throw articles.error;
  if (versions.error) throw versions.error;
  return { notes: notes.data, usages: usageTitles(usages.data, articles.data, versions.data) };
}

export function NotesPicker({ subteams = [] }) {
  const { route } = useLocation();
  const weeks = useMemo(() => recentWeeks(new Date(), 4), []);
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [subteam, setSubteam] = useState('');
  const [week, setWeek] = useState('');
  const [selected, setSelected] = useState([]);
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadNotes(weeks).then(
      (data) => { if (!stopped) setState({ status: 'ready', ...data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [attempt]);

  const rows = state.status === 'ready' ? pickerRows(state.notes, state.usages, subteams) : [];
  const shown = filterRows(rows, { subteam, week });
  const usable = selectableIds(rows, selected);

  function toggle(noteId, checked) {
    const next = checked ? [...selected, noteId] : selected.filter((id) => id !== noteId);
    setSelected(next);
    if (!titleEdited) {
      const suggestion = draftTitle(rows, selectableIds(rows, next));
      setTitle(suggestion);
      if (!slugEdited) setSlug(slugify(suggestion));
    }
  }

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    const found = {};
    if (usable.length === 0) found.notes = 'En az bir dış metni olan not seçin.';
    if (!title.trim()) found.title = 'Başlık yazın.';
    if (!isValidSlug(slug)) found.slug = 'Adres yalnız küçük harf, rakam ve tire içerebilir.';
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    const { data, error: rpcError } = await supabase.rpc('create_article_from_notes', {
      p_note_ids: usable, p_title: title.trim(), p_slug: slug,
    });
    setBusy(false);
    if (rpcError) {
      const message = errorText(rpcError);
      if (/adres/i.test(message)) setErrors({ slug: message });
      else setError(message);
      return;
    }
    rememberSkipped(globalThis.sessionStorage, data.articleId, data.skipped || [], rows);
    route(`/panel/haberler/${data.articleId}/`);
  }

  if (state.status === 'loading') return html`<p class="muted" role="status">Haftalık notlar yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      <div role="alert">
        <p class="card-text">Haftalık notlar okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </div>
    `;
  }

  return html`
    <form class="stack" aria-label="Haftalık notlardan haber" onSubmit=${create} noValidate>
      <p class="field-hint">Yalnız liderin dışarıya uygun bulduğu metin gösterilir; takım içi alanlar bu listede yoktur.</p>
      <div class="row-actions">
        <${SelectField} id="picker-subteam" label="Ekip" value=${subteam} onChange=${setSubteam}>
          <option value="">Tüm ekipler</option>
          ${subteams.map((team) => html`<option value=${team.slug}>${team.name}</option>`)}
        <//>
        <${SelectField} id="picker-week" label="Hafta" value=${week} onChange=${setWeek}>
          <option value="">Son dört hafta</option>
          ${weeks.map((item) => html`<option value=${item}>${weekLabel(item)}</option>`)}
        <//>
      </div>
      ${rows.length === 0 && html`<p class="card-text muted" role="status">Son dört haftada not yok.</p>`}
      ${rows.length > 0 && shown.length === 0 && html`<p class="card-text muted" role="status">Bu süzgeçle eşleşen not yok.</p>`}
      <fieldset class="choice-group" aria-describedby=${errors.notes ? 'picker-notes-error' : undefined}>
        <legend class="field-label">Liderin onayladığı dış metinler</legend>
        <ul class="row-list">
          ${shown.map((row) => {
            const warning = usageWarning(row);
            const boxId = `picker-${row.noteId}`;
            return html`
              <li class="row" key=${row.noteId}>
                <div class="row-main">
                  <label class="choice picker-choice" for=${boxId}>
                    <input id=${boxId} type="checkbox" disabled=${!row.hasExcerpt} checked=${selected.includes(row.noteId)}
                      aria-describedby=${`${boxId}-info`} onChange=${(event) => toggle(row.noteId, event.currentTarget.checked)} />
                    <span class="picker-choice-text">${row.subteamName} · ${weekLabel(row.week)}</span>
                  </label>
                  <p class="row-meta picker-excerpt" id=${`${boxId}-info`}>
                    ${row.hasExcerpt ? row.excerpt : 'Liderin dış metni yok'}
                    ${warning && html` <span class="field-error">${warning}</span>`}
                  </p>
                </div>
              </li>`;
          })}
        </ul>
        <p class="field-hint" role="status" aria-live="polite">${selectionSummary(rows, selected)}</p>
        ${errors.notes && html`<p class="field-error" id="picker-notes-error" role="alert">${errors.notes}</p>`}
      </fieldset>
      <${Field} id="picker-title" label="Başlık" autocomplete="off" maxLength=${160} value=${title} error=${errors.title}
        onInput=${(value) => { setTitle(value); setTitleEdited(true); if (!slugEdited) setSlug(slugify(value)); }} />
      <${Field} id="picker-slug" label="Adres" autocomplete="off" maxLength=${80} value=${slug}
        hint=${`Sitede: /gunluk/${slug || '…'}/`} error=${errors.slug}
        onInput=${(value) => { setSlugEdited(true); setSlug(value.trim()); }} />
      <${FormMessage} error=${error} />
      <button type="submit" class="button button-primary news-submit" disabled=${busy || usable.length === 0}
        aria-busy=${busy ? 'true' : undefined}>Taslak oluştur</button>
    </form>
  `;
}
