// /panel/haftalik/ — the weekly note of the member's own subteam. Three inner fields stay inside
// the team; the lead alone also writes the short outward text that a news draft may use.
// The note saves itself (createAutosave). The row has no lock column, so updated_at is the lock:
// a save that matches no row means a teammate saved first, and the typed text is kept.
// Nothing is sent outside the panel.
import { html } from 'htm/preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { createAutosave } from '../lib/autosave.js';
import { errorText } from '../lib/directory.js';
import { addDays, canEditExcerpt, weekLabel, weekStart, writableSubteams } from '../lib/weeks.js';
import { SelectField, TextAreaField } from '../components/form-controls.js';

const COLUMNS = 'subteam, week_start, done, next, needs_help, public_excerpt, updated_at';
const SAVE_TEXT = {
  idle: 'Kaydedilmemiş değişiklik var',
  saving: 'Kaydediliyor…',
  saved: 'Kaydedildi',
  conflict: 'Bu not başka bir yerde değişti. Yazdığınız metin ekranda duruyor; kopyalayıp sayfayı yenileyin.',
  error: 'Kaydedilemedi. Bağlantınızı kontrol edin; bir sonraki değişiklikte yeniden denenir.',
};

function useAutosave(subteam, week, note) {
  return useMemo(() => createAutosave({
    lockVersion: note?.updated_at || null,
    save: async (patch, lock) => {
      if (lock === null) {
        const { data, error } = await supabase.from('weekly_notes')
          .insert({ subteam, week_start: week, ...patch }).select('updated_at').single();
        if (error?.code === '23505') return { conflict: true };
        if (error) throw error;
        return { lockVersion: data.updated_at };
      }
      const { data, error } = await supabase.from('weekly_notes').update(patch)
        .eq('subteam', subteam).eq('week_start', week).eq('updated_at', lock).select('updated_at');
      if (error) throw error;
      if (!data || data.length === 0) return { conflict: true };
      return { lockVersion: data[0].updated_at };
    },
  }), [subteam, week]);
}

function NoteForm({ profile, subteam, subteamName, week, note }) {
  const autosave = useAutosave(subteam, week, note);
  const [form, setForm] = useState({
    done: note?.done || '', next: note?.next || '', needs_help: note?.needs_help || '', public_excerpt: note?.public_excerpt || '',
  });
  const [status, setStatus] = useState('saved');
  const lead = canEditExcerpt(profile, subteam);
  const failed = status === 'conflict' || status === 'error';

  useEffect(() => {
    const stop = autosave.subscribe(setStatus);
    return () => { stop(); autosave.flush(); };
  }, [autosave]);

  const change = (field) => (value) => {
    setForm((current) => ({ ...current, [field]: value }));
    autosave.schedule({ [field]: value });
  };

  return html`
    <form class="card stack" aria-label=${`${subteamName} haftalık notu`} onSubmit=${(event) => { event.preventDefault(); autosave.flush(); }} noValidate>
      <fieldset class="note-area note-area-internal">
        <legend class="note-area-title">Takım içi notlar</legend>
        <p class="field-hint">Yalnız takım üyeleri görür. Habere gitmez.</p>
        <${TextAreaField} id="note-done" label="Bu hafta ne yaptık?" rows=${4} value=${form.done} onInput=${change('done')} />
        <${TextAreaField} id="note-next" label="Sonraki adım" rows=${3} value=${form.next} onInput=${change('next')} />
        <${TextAreaField} id="note-needs-help" label="Başka ekipten ne bekliyoruz?" rows=${3} value=${form.needs_help}
          onInput=${change('needs_help')} />
      </fieldset>
      <fieldset class="note-area note-area-shareable">
        <legend class="note-area-title">Liderin onayladığı dış metin</legend>
        <p class="field-hint">Haberde yalnız bu metin kullanılabilir.</p>
        ${lead
          ? html`<${TextAreaField} id="note-public" label="Dışarıda paylaşılabilecek kısa metin" rows=${3}
              value=${form.public_excerpt} onInput=${change('public_excerpt')}
              hint="İsim, iletişim bilgisi ve iç sorunlar yazmayın." />`
          : html`<p class="card-text">Dışarıda paylaşılabilecek kısa metni ekip lideri yazar.</p>`}
      </fieldset>
      <p class="form-message" role="status" aria-live="polite">${failed ? '' : SAVE_TEXT[status]}</p>
      ${failed && html`<p class="form-message is-error" role="alert">${SAVE_TEXT[status]}</p>`}
      <div class="row-actions">
        <button type="submit" class="button button-secondary" disabled=${status === 'saving'}>Şimdi kaydet</button>
      </div>
    </form>
  `;
}

export function WeeklyNoteScreen({ profile, subteamNames = {} }) {
  const teams = writableSubteams(profile);
  const current = weekStart(new Date());
  const [subteam, setSubteam] = useState(teams[0] || '');
  const [week, setWeek] = useState(current);
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!subteam) return undefined;
    let stopped = false;
    setState({ status: 'loading' });
    supabase.from('weekly_notes').select(COLUMNS).eq('subteam', subteam).eq('week_start', week).maybeSingle()
      .then(({ data, error }) => {
        if (stopped) return;
        setState(error ? { status: 'error', message: errorText(error) } : { status: 'ready', note: data });
      });
    return () => { stopped = true; };
  }, [subteam, week, attempt]);

  const heading = html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Haftalık not</h1></header>`;
  if (teams.length === 0) {
    return html`${heading}<section class="card"><p class="card-text">Haftalık not ekibinizin üyeleri tarafından yazılır. Bir ekibe bağlı değilsiniz.</p></section>`;
  }
  const name = subteamNames[subteam] || subteam;

  return html`
    ${heading}
    <section class="card stack" aria-label="Hafta ve ekip">
      ${teams.length > 1 && html`
        <${SelectField} id="note-subteam" label="Ekip" value=${subteam} onChange=${setSubteam}>
          ${teams.map((slug) => html`<option value=${slug}>${subteamNames[slug] || slug}</option>`)}
        <//>`}
      <div class="week-nav" role="group" aria-label="Hafta seçimi">
        <button type="button" class="button button-secondary" onClick=${() => setWeek(addDays(week, -7))}>Önceki hafta</button>
        <p class="card-text week-nav-label" role="status" aria-live="polite">${weekLabel(week)}${week === current ? ' · bu hafta' : ''}</p>
        <button type="button" class="button button-secondary" disabled=${week >= current}
          onClick=${() => setWeek(addDays(week, 7))}>Sonraki hafta</button>
      </div>
      ${state.status === 'ready' && html`<p class="row-meta">${state.note ? `${name} notu yazıldı.` : `${name} için ${week === current ? 'bu hafta' : 'seçilen haftada'} not yok.`}</p>`}
    </section>
    ${state.status === 'loading' && html`<p class="muted" role="status">Not yükleniyor…</p>`}
    ${state.status === 'error' && html`
      <section class="card" role="alert">
        <p class="card-text">Not okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>`}
    ${state.status === 'ready' && html`<${NoteForm} key=${`${subteam}:${week}:${attempt}`} profile=${profile}
      subteam=${subteam} subteamName=${name} week=${week} note=${state.note} />`}
  `;
}
