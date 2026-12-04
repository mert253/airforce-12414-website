// /panel/takvim/yeni/ and /panel/takvim/<id>/duzenle/ — create or edit a meeting (leads for their
// subteams, pm, admin). Times are Istanbul times. Changing the time or place clears earlier
// answers and notifies the invitees (database triggers).
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { Field, FormMessage } from '../components/field.js';
import { ErrorSummary, FormSection, LoadError } from '../components/form-parts.js';
import { TextAreaField } from '../components/form-controls.js';
import { errorText } from '../lib/directory.js';
import { errorSummary, firstInvalidId, inviteSummary, onlyChoice, suggestEnd } from '../lib/form-helpers.js';
import {
  canManageMeetings, isoToIstanbulInput, istanbulInputToIso, manageableSubteams, validateMeeting,
} from '../lib/meetings.js';

const FIELD_ORDER = ['title', 'date', 'start', 'end', 'location', 'subteams'];
const FIELD_IDS = {
  title: 'meeting-title', date: 'meeting-date', start: 'meeting-start', end: 'meeting-end', location: 'meeting-location',
  subteams: 'meeting-subteams-first',
};
const EMPTY = { title: '', date: '', start: '', end: '', location: '', agenda: '', subteams: [] };

export function MeetingFormScreen({ id, profile, subteams = [] }) {
  const { route } = useLocation();
  const [state, setState] = useState(id ? { status: 'loading' } : { status: 'ready' });
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));
  // Picking a start time proposes an end an hour later, only while the end is still empty.
  const setStart = (value) => setForm((current) => ({ ...current, start: value, end: current.end || suggestEnd(value) }));

  const teams = manageableSubteams(profile, subteams);
  const teamKey = teams.map((team) => team.slug).join(',');
  const wholeTeamAllowed = profile.grants.includes('pm') || profile.grants.includes('admin');
  // A lead of one team (no whole-team invite) has nothing to choose: preselect it on a new meeting.
  useEffect(() => {
    if (id || wholeTeamAllowed) return;
    setForm((current) => (current.subteams.length > 0 || !onlyChoice(teams) ? current : { ...current, subteams: [onlyChoice(teams)] }));
  }, [id, wholeTeamAllowed, teamKey]);

  useEffect(() => {
    if (!id) return undefined;
    let stopped = false;
    supabase.from('meetings').select('id, title, starts_at, ends_at, location, subteams, agenda, cancelled_at')
      .eq('id', id).maybeSingle().then(({ data, error: loadError }) => {
        if (stopped) return;
        if (loadError) return setState({ status: 'error' });
        if (!data) return setState({ status: 'missing' });
        const start = isoToIstanbulInput(data.starts_at);
        const end = isoToIstanbulInput(data.ends_at);
        setForm({
          title: data.title, date: start.date, start: start.time, end: end.time, location: data.location,
          agenda: data.agenda || '', subteams: data.subteams || [],
        });
        setState({ status: 'ready', cancelled: Boolean(data.cancelled_at), original: data });
      });
    return () => { stopped = true; };
  }, [id, attempt]);

  const retry = () => { setState({ status: 'loading' }); setAttempt((count) => count + 1); };
  const heading = (title) => html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">${title}</h1></header>`;
  const title = id ? 'Toplantıyı düzenle' : 'Toplantı ekle';
  if (!canManageMeetings(profile)) {
    return html`${heading('Yetkiniz yok')}<section class="card"><p class="card-text">Toplantıları yalnız ekip liderleri ve proje yönetimi ekler.</p></section>`;
  }
  if (state.status === 'loading') return html`${heading(title)}<p class="muted" role="status">Yükleniyor…</p>`;
  if (state.status === 'missing') return html`${heading('Toplantı bulunamadı')}<section class="card"><p class="card-text"><a href="/panel/takvim/">Takvime dön</a></p></section>`;
  if (state.status === 'error') return html`${heading(title)}<${LoadError} onRetry=${retry} />`;
  if (state.cancelled) return html`${heading('Toplantı iptal edildi')}<section class="card"><p class="card-text">İptal edilen toplantı düzenlenemez.</p></section>`;

  const toggle = (slug, on) => set('subteams')(on ? [...form.subteams, slug] : form.subteams.filter((item) => item !== slug));

  async function save(event) {
    event.preventDefault();
    const found = validateMeeting(form, profile);
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) {
      document.getElementById(firstInvalidId(found, FIELD_ORDER, FIELD_IDS))?.focus();
      return;
    }
    const starts = istanbulInputToIso(form.date, form.start);
    const ends = istanbulInputToIso(form.date, form.end);
    setBusy(true);
    const payload = {
      title: form.title.trim(), starts_at: starts, ends_at: ends, location: form.location.trim(),
      subteams: form.subteams, agenda: form.agenda,
    };
    let meetingId = id;
    if (id) {
      const { error: updateError } = await supabase.from('meetings').update(payload).eq('id', id);
      if (updateError) { setBusy(false); return setError(errorText(updateError)); }
    } else {
      const { data, error: insertError } = await supabase.from('meetings').insert(payload).select('id').single();
      if (insertError) { setBusy(false); return setError(errorText(insertError)); }
      meetingId = data.id;
    }
    setBusy(false);
    route(`/panel/takvim/${meetingId}/`);
  }

  return html`
    ${heading(title)}
    <form class="card form-long" onSubmit=${save} noValidate>
      <${ErrorSummary} items=${errorSummary(errors, FIELD_ORDER, FIELD_IDS)} />
      <${FormSection} id="meeting-when" title="Ne zaman, nerede?" hint="Saatler İstanbul saatidir (UTC+3, yıl boyunca).">
        <${Field} id="meeting-title" label="Başlık" value=${form.title} onInput=${set('title')} error=${errors.title} required />
        <${Field} id="meeting-date" label="Tarih" type="date" value=${form.date} onInput=${set('date')} error=${errors.date} />
        <div class="field-pair">
          <${Field} id="meeting-start" label="Başlangıç" type="time" value=${form.start} onInput=${setStart} error=${errors.start} />
          <${Field} id="meeting-end" label="Bitiş" type="time" value=${form.end} onInput=${set('end')} error=${errors.end} />
        </div>
        <${Field} id="meeting-location" label="Yer" value=${form.location} onInput=${set('location')} error=${errors.location} />
      <//>
      <${FormSection} id="meeting-who" title="Kimler davetli?" hint="Davet edilen ekibin üyeleri bildirim alır.">
        <fieldset class="choice-group" aria-describedby=${errors.subteams ? 'meeting-subteams-error' : 'meeting-subteams-hint'}>
          <legend class="field-label">Davetli ekipler</legend>
          <div class="choice-grid">
            ${teams.map((team, index) => html`
              <label class="choice" key=${team.slug}><input type="checkbox" id=${index === 0 ? 'meeting-subteams-first' : undefined}
                checked=${form.subteams.includes(team.slug)}
                onChange=${(event) => toggle(team.slug, event.currentTarget.checked)} />${team.name}</label>`)}
          </div>
          <p class="field-hint" id="meeting-subteams-hint">${wholeTeamAllowed ? 'Hiçbiri seçilmezse tüm takım davet edilir.' : 'Yalnız lideri olduğunuz ekipleri davet edebilirsiniz.'}</p>
          ${errors.subteams && html`<p class="field-error" id="meeting-subteams-error">${errors.subteams}</p>`}
        </fieldset>
        <p class="form-scope" role="status">${inviteSummary(form.subteams, teams, wholeTeamAllowed)}</p>
        <${TextAreaField} id="meeting-agenda" label="Gündem" value=${form.agenda} onInput=${set('agenda')} rows=${4} />
        ${id && html`<div class="form-callout"><p>Saati ya da yeri değiştirirseniz önceki katılım yanıtları silinir ve davetlilere bildirim gider.</p></div>`}
      <//>
      <${FormMessage} error=${error} />
      <div class="form-actions">
        <button type="submit" class="button button-primary" disabled=${busy}>${busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        <a class="button button-ghost" href=${id ? `/panel/takvim/${id}/` : '/panel/takvim/'}>Vazgeç</a>
      </div>
    </form>
  `;
}
