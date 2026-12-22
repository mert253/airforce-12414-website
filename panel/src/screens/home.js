// /panel/ — Bugün. Cards depend on the member's role (homeSections): the next meeting with a
// one-tap answer, the member's own tasks (or the team's pinned resources when there are none),
// announcements, and one extra card for a publisher, a pm and a subteam lead.
// Everything is read under RLS; the order and wording come from lib/today.js.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { formatIstanbul, istanbulDate } from '../lib/format.js';
import { saveRsvp } from '../lib/meeting-data.js';
import { pendingReviewCount } from '../lib/article-state.js';
import { statusLabel } from '../lib/tasks.js';
import {
  activeAnnouncements, blockedCount, changedMeetingIds, evidenceLabel, homeSections, myTaskCards, nextMeeting,
  safeHttpsUrl, waitingText,
} from '../lib/today.js';
import { fridayCue, isFriday, weekStart } from '../lib/weeks.js';
import { StatusPill } from '../components/status-pill.js';

const RSVP_LABELS = { yes: 'Katılacağım', no: 'Katılamayacağım', maybe: 'Belirsiz' };
// What the member acts on; the meeting and the announcements sit beside it on a wide screen.
const MAIN_COLUMN = ['note_missing', 'review_queue', 'cross_team', 'team_waiting', 'my_tasks', 'team_resources'];
const FAILED = 'İşlem tamamlanamadı. Biraz sonra tekrar deneyin.';

async function loadToday(profile) {
  const nowIso = new Date().toISOString();
  const isPm = profile.grants.includes('pm');
  const now = new Date();
  const leadOnFriday = isFriday(now) && profile.subteams.some((team) => team.isLead);
  const [meetings, rsvps, tasks, announcements, acks, changes, resources, crossTeam, weeklyNotes] = await Promise.all([
    supabase.from('meetings').select('id, title, starts_at, ends_at, location, cancelled_at')
      .gt('ends_at', nowIso).order('starts_at').limit(10),
    supabase.from('meeting_rsvps').select('meeting_id, response').eq('member_id', profile.id),
    supabase.from('tasks').select('id, title, status, due_date, subteam, owner_id, evidence_url, waiting_on_subteam, task_helpers(member_id)')
      .neq('status', 'done').limit(500),
    supabase.from('announcements').select('id, body, importance, pinned, starts_at, ends_at').gt('ends_at', nowIso),
    supabase.from('announcement_acks').select('announcement_id').eq('member_id', profile.id),
    supabase.from('notifications').select('kind, title, link, read_at').eq('kind', 'meeting.changed').is('read_at', null),
    supabase.from('resources').select('id, title, url, kind, subteam, pinned').eq('pinned', true).order('title').limit(8),
    isPm ? supabase.from('cross_team_waiting').select('task_id, blocking_task_id') : Promise.resolve({ data: [] }),
    leadOnFriday ? supabase.from('weekly_notes').select('subteam, week_start').eq('week_start', weekStart(now)) : Promise.resolve({ data: [] }),
  ]);
  const failed = [meetings, rsvps, tasks, announcements, acks, resources, crossTeam].find((result) => result.error);
  if (failed) throw failed.error;
  return {
    meetings: meetings.data,
    rsvps: Object.fromEntries(rsvps.data.map((row) => [row.meeting_id, row.response])),
    tasks: tasks.data.map(({ task_helpers: helpers, ...task }) => ({ ...task, helper_ids: (helpers || []).map((item) => item.member_id) })),
    announcements: announcements.data,
    acked: new Set(acks.data.map((row) => row.announcement_id)),
    // A failed notice read only hides the "Saat değişti" label.
    notices: changes.error ? [] : changes.data,
    resources: resources.data,
    crossTeam: crossTeam.data,
    // A failed read must not claim a note is missing, so the cue is simply left out then.
    missingNotes: weeklyNotes.error ? [] : fridayCue(profile, weeklyNotes.data, now),
  };
}

function MeetingCard({ profile, meetings, rsvps, notices }) {
  const meeting = nextMeeting(meetings, new Date());
  const [answers, setAnswers] = useState(rsvps);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (!meeting) {
    return html`
      <section class="card" aria-labelledby="today-meeting">
        <h2 class="card-title" id="today-meeting">Sıradaki toplantı</h2>
        <p class="card-text">Yaklaşan toplantı yok.</p>
        <p class="card-text"><a href="/panel/takvim/">Takvime bak</a></p>
      </section>
    `;
  }
  const changed = changedMeetingIds([meeting], notices).has(meeting.id);
  const answer = answers[meeting.id];

  async function reply(response) {
    setBusy(true);
    setMessage('');
    const { error } = await saveRsvp(meeting.id, profile.id, response);
    setBusy(false);
    if (error) {
      return setMessage(/meeting_cancelled/.test(error.message || '') ? 'Bu toplantı iptal edildi.' : FAILED);
    }
    setAnswers((current) => ({ ...current, [meeting.id]: response }));
    setMessage(`Yanıtınız kaydedildi: ${RSVP_LABELS[response]}.`);
  }

  return html`
    <section class="card" aria-labelledby="today-meeting">
      <p class="screen-kicker">Sıradaki toplantı</p>
      <h2 class="card-title" id="today-meeting"><a href=${`/panel/takvim/${meeting.id}/`}>${meeting.title}</a></h2>
      <p class="card-text">
        <time datetime=${meeting.starts_at}>${formatIstanbul(meeting.starts_at, 'meeting')}</time> · ${meeting.location}
        ${changed && html` <${StatusPill} tone="warn">Saat değişti<//>`}
      </p>
      <p class="card-text muted">${answer ? `Yanıtınız: ${RSVP_LABELS[answer]}` : 'Henüz yanıt vermediniz.'}</p>
      <div class="row-actions">
        <button type="button" class="button button-primary" aria-pressed=${answer === 'yes'} disabled=${busy}
          onClick=${() => reply('yes')}>${RSVP_LABELS.yes}</button>
      </div>
      <details class="more-answers">
        <summary>Diğer yanıtlar</summary>
        <div class="row-actions">
          ${['no', 'maybe'].map((response) => html`
            <button type="button" class="button button-secondary" aria-pressed=${answer === response} disabled=${busy}
              onClick=${() => reply(response)}>${RSVP_LABELS[response]}</button>
          `)}
        </div>
      </details>
      <p class="sr-status" role="status">${message}</p>
    </section>
  `;
}

function TaskCards({ cards, subteamNames }) {
  return html`
    <section class="card" aria-labelledby="today-tasks">
      <h2 class="card-title" id="today-tasks">Bana atanan</h2>
      <ul class="row-list">
        ${cards.map((task) => {
          const waiting = waitingText(task, subteamNames);
          const evidence = safeHttpsUrl(task.evidence_url);
          return html`
            <li class="row when-row" key=${task.id}>
              <span class=${`row-when${task.overdue ? ' is-late' : task.dueLabel ? '' : ' is-empty'}`}>${task.dueLabel || 'Tarih yok'}</span>
              <div class="row-main">
                <a class="row-title" href=${`/panel/islerim/${task.id}/`}>${task.title}</a>
                <span class="row-meta">
                  <${StatusPill} tone=${task.status === 'waiting' ? 'warn' : 'neutral'}>${statusLabel(task.status)}<//>
                </span>
                ${waiting && html`<span class="row-meta">${waiting}</span>`}
                ${evidence && html`<a class="row-meta" href=${evidence} target="_blank" rel="noopener noreferrer">${evidenceLabel(evidence)}</a>`}
              </div>
            </li>
          `;
        })}
      </ul>
    </section>
  `;
}

function Announcements({ profile, list, acked }) {
  const [done, setDone] = useState(acked);
  const [message, setMessage] = useState('');
  if (list.length === 0) return null;

  async function acknowledge(id) {
    setMessage('');
    const { error } = await supabase.from('announcement_acks').insert({ announcement_id: id, member_id: profile.id });
    if (error && error.code !== '23505') return setMessage(FAILED);
    setDone((current) => new Set([...current, id]));
  }

  return html`
    <section class="card" aria-labelledby="today-announcements">
      <h2 class="card-title" id="today-announcements">Duyurular</h2>
      <ul class="row-list">
        ${list.map((item) => html`
          <li class="row" key=${item.id}>
            <div class="row-main">
              <span class="row-meta">
                ${item.importance === 'critical' && html`<${StatusPill} tone="danger">Önemli<//> `}
                ${item.pinned && html`<${StatusPill} tone="neutral">Sabit<//>`}
              </span>
              <span class="card-text announcement-body">${item.body}</span>
            </div>
            ${item.importance === 'critical' && (done.has(item.id)
              ? html`<span class="row-meta">Okundu</span>`
              : html`<div class="row-actions"><button type="button" class="button button-secondary" onClick=${() => acknowledge(item.id)}>Okudum</button></div>`)}
          </li>
        `)}
      </ul>
      <p class="sr-status" role="status">${message}</p>
    </section>
  `;
}

function Resources({ list }) {
  return html`
    <section class="card" aria-labelledby="today-resources">
      <h2 class="card-title" id="today-resources">Size atanmış açık iş yok.</h2>
      <p class="card-text"><a href="/panel/islerim/">İşlerim'e bak</a></p>
      ${list.length > 0
        ? html`
          <p class="card-text muted">Ekibinizin sabit kaynakları:</p>
          <ul class="link-list">
            ${list.map((item) => {
              const href = safeHttpsUrl(item.url);
              return html`<li>${href
                ? html`<a class="link-list-item" href=${href} target="_blank" rel="noopener noreferrer">${item.title}</a>`
                : html`<span class="row-meta">${item.title} · bağlantı kullanılamıyor</span>`}</li>`;
            })}
          </ul>`
        : html`<p class="card-text muted">Ekibiniz için sabitlenmiş kaynak yok.</p>`}
    </section>
  `;
}

function CountCard({ id, href, text }) {
  return html`
    <a class="home-alert" id=${id} href=${href}>${text}</a>
  `;
}

function ReviewCard() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let stopped = false;
    supabase.from('article_versions').select('article_id, status').eq('status', 'in_review').then(({ data, error }) => {
      if (!stopped && !error) setCount(pendingReviewCount(data || []));
    });
    return () => { stopped = true; };
  }, []);
  if (count === 0) return null;
  return html`
    <a class="home-alert" href="/panel/yayin/">İnceleme bekleyen ${count} haber</a>
  `;
}

export function HomeScreen({ profile, subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const nowIso = new Date().toISOString();
  const today = formatIstanbul(nowIso, 'long');

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadToday(profile).then(
      (data) => { if (!stopped) setState({ status: 'ready', data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  const heading = (summary) => html`
    <header class="screen-heading today-head">
      <h1 class="screen-title" tabindex="-1">Bugün</h1>
      <p class="today-date"><time datetime=${istanbulDate(nowIso)}>${today}</time></p>
      ${summary}
    </header>
  `;

  if (state.status === 'loading') {
    return html`${heading()}<p class="muted" role="status">Bugünün işleri yükleniyor…</p>`;
  }
  if (state.status === 'error') {
    return html`
      ${heading()}
      <section class="card" role="alert">
        <p class="card-text">Bugün ekranı okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const { data } = state;
  const now = new Date();
  const cards = myTaskCards(data.tasks, profile.id, now);
  const leadTeams = profile.subteams.filter((team) => team.isLead).map((team) => team.slug);
  const waitingInTeams = data.tasks.filter((task) => leadTeams.includes(task.subteam) && task.status === 'waiting').length;
  const announcements = activeAnnouncements(data.announcements, now);
  const blocked = blockedCount(data.crossTeam);

  // Called rather than mounted as components, so a re-render keeps each card's own state.
  const sections = {
    meeting: () => html`<${MeetingCard} profile=${profile} meetings=${data.meetings} rsvps=${data.rsvps} notices=${data.notices} />`,
    review_queue: () => html`<${ReviewCard} />`,
    cross_team: () => html`<${CountCard} id="today-cross" href="/panel/bekleyen/" text=${`Başka ekibi durduran ${blocked} iş`} />`,
    team_waiting: () => html`<${CountCard} id="today-team" href="/panel/islerim/" text=${`Ekibinizde bekleyen ${waitingInTeams} iş`} />`,
    note_missing: () => html`<${CountCard} id="today-note" href="/panel/haftalik/"
      text=${`Bu haftanın notu eksik: ${data.missingNotes.map((slug) => subteamNames[slug] || slug).join(', ')}`} />`,
    my_tasks: () => html`<${TaskCards} cards=${cards} subteamNames=${subteamNames} />`,
    team_resources: () => html`<${Resources} list=${data.resources} />`,
    announcements: () => html`<${Announcements} profile=${profile} list=${announcements} acked=${data.acked} />`,
  };

  const overdue = cards.filter((task) => task.overdue).length;
  const dueToday = cards.filter((task) => task.dueLabel === 'Bugün').length;
  const nextDue = cards.find((task) => !task.overdue && task.dueLabel && task.dueLabel !== 'Bugün');
  const overview = html`
      <ul class="today-facts" aria-label="Günün özeti">
        ${overdue > 0 && html`<li class="today-fact today-fact-danger">Gecikmiş: ${overdue} iş</li>`}
        ${dueToday > 0 && html`<li class="today-fact today-fact-warn">Bugün teslim: ${dueToday} iş</li>`}
        ${nextDue && html`<li class="today-fact">Sıradaki teslim: ${nextDue.dueLabel}</li>`}
        <li class="today-fact">Açık işim: ${cards.length}</li>
      </ul>
  `;

  // Zero is not news: a count card shows only when something waits.
  const hidden = { cross_team: blocked === 0, team_waiting: waitingInTeams === 0 };
  const names = homeSections(profile, { taskCount: cards.length, noteMissing: data.missingNotes.length > 0 }).filter((name) => !hidden[name]);
  const main = names.filter((name) => MAIN_COLUMN.includes(name));
  const side = names.filter((name) => !MAIN_COLUMN.includes(name));
  return html`
    ${heading(overview)}
    <div class="today-board">
      <div class="today-column">${main.map((name) => sections[name]())}</div>
      <div class="today-column">${side.map((name) => sections[name]())}</div>
    </div>
  `;
}
