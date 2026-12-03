// /panel/duyurular/ — active announcements for the member's audience, with the "Okudum"
// acknowledgement on critical ones only. A lead (for their own subteams), pm and admin also get
// "Duyuru ekle" and, on critical announcements they manage, the read count with the names.
// /panel/duyurular/yeni/ — the form. Reads and writes go through RLS; the server enforces scope again.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { Field, FormMessage } from '../components/field.js';
import { TextAreaField } from '../components/form-controls.js';
import { FormSection } from '../components/form-parts.js';
import { firstInvalidId } from '../lib/form-helpers.js';
import { StatusPill } from '../components/status-pill.js';
import { FAILED, errorText, useDirectory } from '../lib/directory.js';
import { dayMonth, istanbulDate } from '../lib/format.js';
import { istanbulInputToIso, canManageMeeting } from '../lib/meetings.js';
import { activeAnnouncements } from '../lib/today.js';
import {
  ackProgress, announcementAudience, audienceSummary, canAuthorAnnouncements, defaultEnds, todayInput, validateAnnouncement,
} from '../lib/announcements.js';

async function loadAnnouncements(profile) {
  const [list, mine] = await Promise.all([
    supabase.from('announcements').select('id, body, subteams, importance, pinned, starts_at, ends_at')
      .gt('ends_at', new Date().toISOString()).limit(200),
    supabase.from('announcement_acks').select('announcement_id').eq('member_id', profile.id),
  ]);
  if (list.error) throw list.error;
  if (mine.error) throw mine.error;
  return { list: list.data, acked: new Set(mine.data.map((row) => row.announcement_id)) };
}

function ReadCount({ item, directory }) {
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    let stopped = false;
    supabase.from('announcement_acks').select('member_id').eq('announcement_id', item.id).then(({ data, error }) => {
      if (stopped) return;
      setState(error ? { status: 'error' } : { status: 'ready', acks: data });
    });
    return () => { stopped = true; };
  }, [item.id]);
  if (state.status === 'loading') return html`<p class="row-meta" role="status">Okunma sayısı yükleniyor…</p>`;
  if (state.status === 'error') return html`<p class="row-meta">Okunma sayısı okunamadı.</p>`;
  const progress = ackProgress(item, directory, state.acks);
  return html`
    <details class="more-answers">
      <summary>${progress.read}/${progress.total} kişi okudu</summary>
      <p class="card-text"><strong>Okumayanlar:</strong> ${progress.unreadNames.join(', ') || 'Herkes okudu.'}</p>
      <p class="card-text"><strong>Okuyanlar:</strong> ${progress.readNames.join(', ') || 'Henüz kimse okumadı.'}</p>
    </details>
  `;
}

export function AnnouncementsScreen({ profile, subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(new Set());
  const [message, setMessage] = useState('');
  const directory = useDirectory();
  const canAuthor = canAuthorAnnouncements(profile);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadAnnouncements(profile).then(
      (data) => { if (!stopped) { setDone(data.acked); setState({ status: 'ready', list: data.list }); } },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  async function acknowledge(id) {
    setMessage('');
    const { error } = await supabase.from('announcement_acks').insert({ announcement_id: id, member_id: profile.id });
    if (error && error.code !== '23505') return setMessage(FAILED);
    setDone((current) => new Set([...current, id]));
  }

  const heading = html`
    <header class="screen-heading screen-heading-actions">
      <div><h1 class="screen-title" tabindex="-1">Duyurular</h1></div>
      ${canAuthor && html`<a class="button button-primary" href="/panel/duyurular/yeni/">Duyuru ekle</a>`}
    </header>
  `;
  if (state.status === 'loading') return html`${heading}<p class="muted" role="status">Duyurular yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">Duyurular okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const items = activeAnnouncements(state.list, new Date());
  const audienceText = (item) => ((item.subteams || []).length === 0
    ? 'Tüm takım' : item.subteams.map((slug) => subteamNames[slug] || slug).join(', '));
  return html`
    ${heading}
    ${items.length === 0 && html`<section class="card"><p class="card-text muted">Şu an yayında duyuru yok.</p></section>`}
    ${items.length > 0 && html`
      <ul class="row-list card">
        ${items.map((item) => html`
          <li class="row" key=${item.id}>
            <div class="row-main">
              <span class="row-meta">
                ${item.importance === 'critical' && html`<${StatusPill} tone="danger">Önemli<//> `}
                ${item.pinned && html`<${StatusPill} tone="neutral">Sabit<//> `}
                ${audienceText(item)} · ${dayMonth(istanbulDate(item.ends_at))} tarihine kadar
              </span>
              <span class="card-text announcement-body">${item.body}</span>
              ${item.importance === 'critical' && canManageMeeting(item, profile) && directory.status === 'ready'
                && html`<${ReadCount} item=${item} directory=${directory.list} />`}
            </div>
            ${item.importance === 'critical' && (done.has(item.id)
              ? html`<span class="row-meta">Okundu</span>`
              : html`<div class="row-actions"><button type="button" class="button button-secondary" onClick=${() => acknowledge(item.id)}>Okudum</button></div>`)}
          </li>
        `)}
      </ul>`}
    <p class="sr-status" role="status">${message}</p>
  `;
}

const FIELD_ORDER = ['body', 'subteams', 'startDate', 'endDate'];
const FIELD_IDS = { body: 'ann-body', subteams: 'ann-team-0', startDate: 'ann-start', endDate: 'ann-end' };

export function AnnouncementFormScreen({ profile, subteams = [] }) {
  const { route } = useLocation();
  const start = todayInput();
  const [form, setForm] = useState({
    body: '', subteams: [], importance: 'normal', pinned: false, startDate: start, endDate: defaultEnds(start),
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));
  const heading = (title) => html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">${title}</h1></header>`;

  if (!canAuthorAnnouncements(profile)) {
    return html`${heading('Yetkiniz yok')}<section class="card"><p class="card-text">Duyuruları yalnız ekip liderleri ve proje yönetimi yazar.</p></section>`;
  }
  const { teams, wholeTeam } = announcementAudience(profile, subteams);
  const toggle = (slug, on) => set('subteams')(on ? [...form.subteams, slug] : form.subteams.filter((item) => item !== slug));

  async function save(event) {
    event.preventDefault();
    const found = validateAnnouncement(form, profile);
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) {
      document.getElementById(firstInvalidId(found, FIELD_ORDER, FIELD_IDS))?.focus();
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase.from('announcements').insert({
      body: form.body.trim(),
      subteams: form.subteams,
      importance: form.importance,
      pinned: form.pinned,
      starts_at: istanbulInputToIso(form.startDate, '00:00'),
      ends_at: istanbulInputToIso(form.endDate, '23:59'),
    });
    setBusy(false);
    if (insertError) return setError(errorText(insertError));
    route('/panel/duyurular/');
  }

  return html`
    ${heading('Duyuru ekle')}
    <form class="card form-long" onSubmit=${save} noValidate>
      <${FormSection} id="ann-text" title="Duyuru metni">
        <${TextAreaField} id="ann-body" label="Duyuru metni" value=${form.body} onInput=${set('body')} error=${errors.body} rows=${4} />
      <//>
      <${FormSection} id="ann-audience" title="Kimler görecek?">
        <fieldset class="choice-group" aria-describedby=${errors.subteams ? 'ann-subteams-error' : 'ann-subteams-hint'}>
          <legend class="field-label">Hedef ekipler</legend>
          <div class="choice-grid">
            ${teams.map((team, index) => html`
              <label class="choice" key=${team.slug}><input type="checkbox" id=${`ann-team-${index}`} checked=${form.subteams.includes(team.slug)}
                onChange=${(event) => toggle(team.slug, event.currentTarget.checked)} />${team.name}</label>`)}
          </div>
          <p class="field-hint" id="ann-subteams-hint">${audienceSummary(form.subteams, teams, wholeTeam)}${wholeTeam ? ' Hiçbiri seçilmezse tüm takım görür.' : ' Yalnız lideri olduğunuz ekiplere yazabilirsiniz.'}</p>
          ${errors.subteams && html`<p class="field-error" id="ann-subteams-error">${errors.subteams}</p>`}
        </fieldset>
      <//>
      <${FormSection} id="ann-importance" title="Önem ve görünüm">
        <fieldset class="choice-group">
          <legend class="field-label">Önem</legend>
          <div class="choice-grid">
            <label class="choice"><input type="radio" name="importance" checked=${form.importance === 'normal'} onChange=${() => set('importance')('normal')} />Normal</label>
            <label class="choice"><input type="radio" name="importance" checked=${form.importance === 'critical'} onChange=${() => set('importance')('critical')} />Önemli (okundu onayı ister)</label>
          </div>
        </fieldset>
        <label class="choice"><input type="checkbox" checked=${form.pinned} onChange=${(event) => set('pinned')(event.currentTarget.checked)} />Üstte sabitle</label>
      <//>
      <${FormSection} id="ann-dates" title="Ne zaman yayında?">
        <${Field} id="ann-start" label="Başlangıç tarihi" type="date" value=${form.startDate} onInput=${set('startDate')} error=${errors.startDate} />
        <${Field} id="ann-end" label="Bitiş tarihi" type="date" value=${form.endDate} onInput=${set('endDate')} error=${errors.endDate}
          hint="Duyuru, seçtiğiniz bitiş gününün sonuna (İstanbul saatiyle 23:59) kadar yayında kalır. Varsayılan 7 gündür." />
      <//>
      <${FormMessage} error=${error} />
      <div class="row-actions">
        <button type="submit" class="button button-primary" disabled=${busy}>${busy ? 'Kaydediliyor…' : 'Yayınla'}</button>
        <a class="button button-ghost" href="/panel/duyurular/">Vazgeç</a>
      </div>
    </form>
  `;
}
