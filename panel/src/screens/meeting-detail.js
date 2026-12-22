// /panel/takvim/<id>/ — one meeting: my answer, for leaders the answer summary, the attendance
// list after the meeting, cancel (reason required), and decisions with an optional task.
// Members never see other people's answers; RLS returns only the rows the viewer may read.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { formatIstanbul } from '../lib/format.js';
import { StatusPill } from '../components/status-pill.js';
import { Field, FormMessage } from '../components/field.js';
import { SelectField, TextAreaField } from '../components/form-controls.js';
import { useDirectory, nameMap, errorText } from '../lib/directory.js';
import { RSVP_LABELS, saveAttendance, saveRsvp } from '../lib/meeting-data.js';
import {
  attendanceCandidates, attendanceDiff, canManageMeeting, manageableSubteams, rsvpSummary,
} from '../lib/meetings.js';

async function loadMeeting(id, profile) {
  const { data: meeting, error } = await supabase.from('meetings')
    .select('id, title, starts_at, ends_at, location, subteams, agenda, cancelled_at, cancel_reason').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!meeting) return null;
  const [mine, all, attendance, decisions] = await Promise.all([
    supabase.from('meeting_rsvps').select('response').eq('meeting_id', id).eq('member_id', profile.id).maybeSingle(),
    supabase.from('meeting_rsvps').select('member_id, response').eq('meeting_id', id),
    supabase.from('meeting_attendance').select('member_id, attended').eq('meeting_id', id),
    supabase.from('decisions').select('id, decision, rationale, owner_id, revisit_when, task_id, created_at')
      .eq('meeting_id', id).order('created_at'),
  ]);
  for (const result of [mine, all, attendance, decisions]) if (result.error) throw result.error;
  return {
    meeting,
    answer: mine.data?.response || null,
    rsvps: all.data,
    attendance: attendance.data,
    decisions: decisions.data,
  };
}

function RsvpCard({ meeting, answer, onReply, busy }) {
  if (meeting.cancelled_at) return null;
  return html`
    <section class="card" aria-labelledby="meeting-rsvp">
      <h2 class="card-title" id="meeting-rsvp">Katılım yanıtınız</h2>
      <p class="card-text muted">${answer ? `Yanıtınız: ${RSVP_LABELS[answer]}` : 'Henüz yanıt vermediniz.'}</p>
      <div class="row-actions">
        ${['yes', 'no', 'maybe'].map((response) => html`
          <button type="button" key=${response} class=${`button ${answer === response ? 'button-primary' : 'button-secondary'}`}
            aria-pressed=${answer === response} disabled=${busy} onClick=${() => onReply(response)}>${RSVP_LABELS[response]}</button>`)}
      </div>
    </section>
  `;
}

function Attendance({ meeting, rsvps, attendance, candidates, names, onSaved }) {
  const rsvpOf = Object.fromEntries(rsvps.map((row) => [row.member_id, row.response]));
  const saved = Object.fromEntries(attendance.map((row) => [row.member_id, row.attended]));
  // The first time, people who said yes come pre-checked; afterwards the saved marks show.
  const [checked, setChecked] = useState(() => new Set(candidates
    .filter((member) => (attendance.length > 0 ? saved[member.id] : rsvpOf[member.id] === 'yes')).map((member) => member.id)));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMessage('');
    const rows = [];
    for (const member of candidates) {
      const attended = checked.has(member.id);
      const { error } = await saveAttendance(meeting.id, member.id, attended);
      if (error) { setBusy(false); return setMessage(errorText(error)); }
      rows.push({ member_id: member.id, attended });
    }
    setBusy(false);
    onSaved(rows);
    setMessage('Katılım kaydedildi.');
  }

  const diff = attendanceDiff(rsvps, attendance);
  const said = rsvps.filter((row) => row.response === 'yes').length;
  const came = attendance.filter((row) => row.attended).length;
  return html`
    <section class="card" aria-labelledby="meeting-attendance">
      <h2 class="card-title" id="meeting-attendance">Katılımı işaretle</h2>
      <fieldset class="choice-group">
        <legend class="field-label">Toplantıya gelenler</legend>
        <div class="choice-grid">
          ${candidates.map((member) => html`
            <label class="choice" key=${member.id}><input type="checkbox" checked=${checked.has(member.id)}
              onChange=${(event) => setChecked((current) => {
                const next = new Set(current);
                if (event.currentTarget.checked) next.add(member.id); else next.delete(member.id);
                return next;
              })} />${member.display_name}${rsvpOf[member.id] ? html` <span class="muted">(${RSVP_LABELS[rsvpOf[member.id]]})</span>` : ''}</label>`)}
        </div>
      </fieldset>
      <button type="button" class="button button-primary" disabled=${busy} onClick=${save}>${busy ? 'Kaydediliyor…' : 'Katılımı kaydet'}</button>
      <p class="sr-status" role="status">${message}</p>
      ${attendance.length > 0 && html`
        <p class="card-text">${said} kişi geleceğini bildirdi, ${came} kişi katıldı.</p>
        ${diff.said_yes_absent.length > 0 && html`<p class="card-text">Geleceğini söyleyip gelmeyenler: ${diff.said_yes_absent.map((id) => names[id] || '—').join(', ')}</p>`}
        ${diff.attended_without_rsvp.length > 0 && html`<p class="card-text">Yanıt vermeden gelenler: ${diff.attended_without_rsvp.map((id) => names[id] || '—').join(', ')}</p>`}`}
    </section>
  `;
}

function CancelCard({ meeting, onCancelled }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function cancel(event) {
    event.preventDefault();
    if (!reason.trim()) return setError('İptal nedenini yazın.');
    setBusy(true);
    const { error: failure } = await supabase.from('meetings')
      .update({ cancelled_at: new Date().toISOString(), cancel_reason: reason.trim() }).eq('id', meeting.id);
    setBusy(false);
    if (failure) return setError(errorText(failure));
    onCancelled(reason.trim());
  }
  return html`
    <section class="card" aria-labelledby="meeting-cancel">
      <details class="more-answers">
        <summary id="meeting-cancel">İptal et</summary>
        <form onSubmit=${cancel} noValidate>
          <${Field} id="meeting-cancel-reason" label="İptal nedeni" value=${reason} onInput=${setReason}
            error=${error} hint="Davetliler bu nedenle bilgilendirilir." />
          <button type="submit" class="button button-danger" disabled=${busy}>Toplantıyı iptal et</button>
        </form>
      </details>
    </section>
  `;
}

function DecisionForm({ meeting, profile, subteams, directory, onAdded }) {
  const teams = manageableSubteams(profile, subteams);
  const firstTeam = (meeting.subteams || []).find((slug) => teams.some((team) => team.slug === slug)) || teams[0]?.slug || '';
  const [form, setForm] = useState({ decision: '', rationale: '', owner_id: '', revisit_when: '', openTask: false, subteam: firstTeam });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));
  // A task opened by a try whose decision then failed: the next try links it instead of opening another.
  const openedTask = useRef(null);

  async function submit(event) {
    event.preventDefault();
    const found = {};
    if (!form.decision.trim()) found.decision = 'Kararı yazın.';
    if (form.openTask && !form.owner_id) found.owner_id = 'Görev açmak için uygulayanı seçin.';
    if (form.openTask && !form.subteam) found.subteam = 'Görevin ekibini seçin.';
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    let taskId = form.openTask ? openedTask.current : null;
    if (form.openTask && !taskId) {
      const { data, error: taskError } = await supabase.from('tasks').insert({
        title: form.decision.trim().slice(0, 120), subteam: form.subteam, owner_id: form.owner_id,
        done_criteria: form.decision.trim(),
      }).select('id').single();
      if (taskError) { setBusy(false); return setError(errorText(taskError)); }
      taskId = data.id;
      openedTask.current = taskId;
    }
    const row = {
      meeting_id: meeting.id, decision: form.decision.trim(), rationale: form.rationale.trim() || null,
      owner_id: form.owner_id || null, revisit_when: form.revisit_when.trim() || null, task_id: taskId,
    };
    const { data, error: decisionError } = await supabase.from('decisions').insert(row)
      .select('id, decision, rationale, owner_id, revisit_when, task_id, created_at').single();
    setBusy(false);
    if (decisionError) {
      return setError(taskId ? `Görev açıldı ama karar kaydedilemedi. ${errorText(decisionError)}` : errorText(decisionError));
    }
    openedTask.current = null;
    onAdded(data);
    setForm({ decision: '', rationale: '', owner_id: '', revisit_when: '', openTask: false, subteam: firstTeam });
  }

  return html`
    <form onSubmit=${submit} noValidate>
      <h3 class="card-title">Karar ekle</h3>
      <${TextAreaField} id="decision-text" label="Karar" value=${form.decision} onInput=${set('decision')} error=${errors.decision} />
      <${TextAreaField} id="decision-rationale" label="Gerekçe" value=${form.rationale} onInput=${set('rationale')} />
      <${SelectField} id="decision-owner" label="Uygulayan" value=${form.owner_id} onChange=${set('owner_id')} error=${errors.owner_id}>
        <option value="">Seçilmedi</option>
        ${directory.list.map((member) => html`<option value=${member.id}>${member.display_name}</option>`)}
      <//>
      <${Field} id="decision-revisit" label="Yeniden değerlendirme koşulu" value=${form.revisit_when} onInput=${set('revisit_when')}
        hint="Örnek: Prototip testi başarısız olursa." />
      <label class="choice"><input type="checkbox" checked=${form.openTask}
        onChange=${(event) => set('openTask')(event.currentTarget.checked)} />Görev aç</label>
      ${form.openTask && html`
        <${SelectField} id="decision-subteam" label="Görevin ekibi" value=${form.subteam} onChange=${set('subteam')} error=${errors.subteam}
          hint="Görev, uygulayana atanır; bitti ölçütü olarak karar metni yazılır.">
          ${teams.map((team) => html`<option value=${team.slug}>${team.name}</option>`)}
        <//>`}
      <${FormMessage} error=${error} />
      <button type="submit" class="button button-primary" disabled=${busy}>Kararı kaydet</button>
    </form>
  `;
}

export function MeetingDetailScreen({ id, profile, subteams = [], subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const directory = useDirectory();
  const names = nameMap(directory.list);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadMeeting(id, profile).then(
      (data) => { if (!stopped) setState(data ? { status: 'ready', ...data } : { status: 'missing' }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [id, attempt]);

  const back = html`<p class="card-text"><a href="/panel/takvim/">← Takvime dön</a></p>`;
  if (state.status === 'loading') {
    return html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Toplantı</h1></header><p class="muted" role="status">Toplantı yükleniyor…</p>`;
  }
  if (state.status === 'missing') {
    return html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Toplantı bulunamadı</h1></header><section class="card">${back}</section>`;
  }
  if (state.status === 'error') {
    return html`
      <header class="screen-heading"><h1 class="screen-title" tabindex="-1">Toplantı</h1></header>
      <section class="card" role="alert">
        <p class="card-text">Toplantı okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const { meeting, answer, rsvps, attendance, decisions } = state;
  const manager = canManageMeeting(meeting, profile);
  const cancelled = Boolean(meeting.cancelled_at);
  const started = new Date(meeting.starts_at) <= new Date();
  const candidates = manager ? attendanceCandidates(directory.list, meeting, profile) : [];
  const summary = rsvpSummary(rsvps);
  const invited = (meeting.subteams || []).length === 0 ? 'Tüm takım' : meeting.subteams.map((slug) => subteamNames[slug] || slug).join(', ');

  async function reply(response) {
    setBusy(true);
    setMessage('');
    const { error } = await saveRsvp(meeting.id, profile.id, response);
    setBusy(false);
    if (error) return setMessage(errorText(error));
    setState((current) => ({
      ...current,
      answer: response,
      rsvps: [...current.rsvps.filter((row) => row.member_id !== profile.id), { member_id: profile.id, response }],
    }));
    setMessage(`Yanıtınız kaydedildi: ${RSVP_LABELS[response]}.`);
  }

  return html`
    <header class="screen-heading screen-heading-actions">
      <div>
        <p class="screen-kicker">${formatIstanbul(meeting.starts_at, 'datetime')} · ${meeting.location}</p>
        <h1 class=${`screen-title${cancelled ? ' row-struck' : ''}`} tabindex="-1">${meeting.title}</h1>
      </div>
      ${manager && !cancelled && html`<a class="button button-secondary" href=${`/panel/takvim/${meeting.id}/duzenle/`}>Düzenle</a>`}
    </header>
    ${back}
    <section class="card" aria-labelledby="meeting-info">
      <h2 class="card-title" id="meeting-info">Ayrıntılar</h2>
      ${cancelled && html`<p class="card-text"><${StatusPill} tone="danger">İptal edildi · ${meeting.cancel_reason}<//></p>`}
      <p class="card-text">Başlangıç: ${formatIstanbul(meeting.starts_at, 'datetime')}</p>
      <p class="card-text">Bitiş: ${formatIstanbul(meeting.ends_at, 'datetime')}</p>
      <p class="card-text">Davetliler: ${invited}</p>
      <p class="row-meta">Saatler İstanbul saatidir.</p>
      ${meeting.agenda && html`<p class="card-text">Gündem: ${meeting.agenda}</p>`}
    </section>

    <${RsvpCard} meeting=${meeting} answer=${answer} onReply=${reply} busy=${busy} />
    <p class="sr-status" role="status">${message}</p>

    ${manager && !cancelled && html`
      <section class="card" aria-labelledby="meeting-summary">
        <h2 class="card-title" id="meeting-summary">Yanıt özeti</h2>
        <p class="card-text">Katılacağım: ${summary.yes} · Katılamayacağım: ${summary.no} · Belirsiz: ${summary.maybe}</p>
        <p class="row-meta">Yalnız yönettiğiniz ekiplerin yanıtları görünür.</p>
      </section>`}

    ${manager && !cancelled && started && directory.status === 'ready' && html`
      <${Attendance} meeting=${meeting} rsvps=${rsvps} attendance=${attendance} candidates=${candidates} names=${names}
        onSaved=${(rows) => setState((current) => ({ ...current, attendance: rows }))} />`}

    ${manager && !cancelled && html`<${CancelCard} meeting=${meeting}
      onCancelled=${(reason) => setState((current) => ({ ...current, meeting: { ...current.meeting, cancelled_at: new Date().toISOString(), cancel_reason: reason } }))} />`}

    <section class="card" aria-labelledby="meeting-decisions">
      <h2 class="card-title" id="meeting-decisions">Kararlar</h2>
      ${decisions.length === 0
        ? html`<p class="card-text muted">Bu toplantıda kayıtlı karar yok.</p>`
        : html`<ul class="row-list">
          ${decisions.map((item) => html`
            <li class="row" key=${item.id}>
              <div class="row-main">
                <span class="row-title">${item.decision}</span>
                ${item.rationale && html`<span class="row-meta">Gerekçe: ${item.rationale}</span>`}
                ${item.owner_id && html`<span class="row-meta">Uygulayan: ${names[item.owner_id] || '—'}</span>`}
                ${item.revisit_when && html`<span class="row-meta">Yeniden değerlendirme: ${item.revisit_when}</span>`}
                ${item.task_id && html`<a class="row-meta" href=${`/panel/islerim/${item.task_id}/`}>Bağlı göreve git</a>`}
              </div>
            </li>`)}
        </ul>`}
      ${manager && html`<${DecisionForm} meeting=${meeting} profile=${profile} subteams=${subteams} directory=${directory}
        onAdded=${(row) => setState((current) => ({ ...current, decisions: [...current.decisions, row] }))} />`}
    </section>
  `;
}
