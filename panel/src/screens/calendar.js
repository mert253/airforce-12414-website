// /panel/takvim/ — the next 14 days as a list (no month view). A cancelled meeting stays on the
// list, struck through, with its reason. Reads under RLS: members see meetings for their subteams.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { StatusPill } from '../components/status-pill.js';
import { canManageMeetings, groupByDay, meetingTimeRange, upcomingWithin } from '../lib/meetings.js';
import { RSVP_LABELS } from '../lib/meeting-data.js';

async function loadCalendar(profile) {
  const from = new Date().toISOString();
  const until = new Date(Date.now() + 16 * 86400000).toISOString();
  const [meetings, rsvps] = await Promise.all([
    supabase.from('meetings').select('id, title, starts_at, ends_at, location, subteams, cancelled_at, cancel_reason')
      .gt('ends_at', from).lt('starts_at', until).order('starts_at').limit(100),
    supabase.from('meeting_rsvps').select('meeting_id, response').eq('member_id', profile.id),
  ]);
  if (meetings.error) throw meetings.error;
  if (rsvps.error) throw rsvps.error;
  return { meetings: meetings.data, rsvps: Object.fromEntries(rsvps.data.map((row) => [row.meeting_id, row.response])) };
}

export function CalendarScreen({ profile }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadCalendar(profile).then(
      (data) => { if (!stopped) setState({ status: 'ready', ...data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  const heading = html`
    <header class="screen-heading screen-heading-actions">
      <div>
        <p class="screen-kicker">Önümüzdeki 14 gün</p>
        <h1 class="screen-title" tabindex="-1">Takvim</h1>
      </div>
      ${canManageMeetings(profile) && html`<a class="button button-primary" href="/panel/takvim/yeni/">Toplantı ekle</a>`}
    </header>
  `;
  if (state.status === 'loading') return html`${heading}<p class="muted" role="status">Takvim yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">Takvim okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const now = new Date();
  const groups = groupByDay(upcomingWithin(state.meetings, now, 14), now);
  return html`
    ${heading}
    <p class="field-hint">Saatler İstanbul saatidir.</p>
    ${groups.length === 0 && html`<section class="card" role="status"><h2 class="card-title">Önümüzdeki 14 günde toplantı yok</h2><p class="card-text muted">Planlanan toplantılar ve iptaller burada günlere göre listelenir.</p></section>`}
    ${groups.map((group) => html`
      <section aria-labelledby=${`day-${group.date}`} key=${group.date}>
        <h2 class="day-heading" id=${`day-${group.date}`}>${group.label}</h2>
        <ul class="row-list card">
          ${group.items.map((meeting) => {
            const cancelled = Boolean(meeting.cancelled_at);
            const answer = state.rsvps[meeting.id];
            return html`
              <li class=${`row${cancelled ? ' row-struck' : ''}`} key=${meeting.id}>
                <div class="row-main">
                  <a class="row-title" href=${`/panel/takvim/${meeting.id}/`}>${meeting.title}</a>
                  <span class="row-meta">
                    <span class="cal-time">${meetingTimeRange(meeting.starts_at, meeting.ends_at)}</span>
                    <span aria-hidden="true"> · </span><span class="sr-only">, </span>${meeting.location}
                  </span>
                  ${cancelled
                    ? html`
                      <span class="row-meta"><${StatusPill} tone="danger">İptal edildi<//></span>
                      <p class="cal-reason"><span class="cal-reason-label">İptal nedeni:</span> ${meeting.cancel_reason}</p>`
                    : html`<span class="row-meta"><${StatusPill} tone=${answer === 'yes' ? 'ok' : answer ? 'warn' : 'off'}>${answer ? `Yanıtınız: ${RSVP_LABELS[answer]}` : 'Yanıt bekleniyor'}<//></span>`}
                </div>
              </li>
            `;
          })}
        </ul>
      </section>
    `)}
  `;
}
