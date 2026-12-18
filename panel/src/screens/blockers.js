// /panel/bekleyen/ — project management only. Three sections: work that holds another subteam up
// (with "Sorumluya hatırlat"), tasks whose owner is no longer an active member (Devredilmeli),
// and tasks due this week. Reads under RLS; the reminder is public.remind_task (pm only).
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { StatusPill } from '../components/status-pill.js';
import { errorText, nameMap, useDirectory } from '../lib/directory.js';
import { groupBlockers, handoverNeeded, statusLabel, weekDeadlines } from '../lib/tasks.js';
import { dueInfo } from '../lib/today.js';
import { istanbulDate } from '../lib/format.js';

async function loadBlockers() {
  const [rows, tasks] = await Promise.all([
    supabase.from('cross_team_waiting')
      .select('task_id, subteam, due_date, blocking_task_id, blocking_title, blocking_subteam, blocking_owner_id').limit(500),
    supabase.from('tasks').select('id, title, status, due_date, subteam, owner_id').neq('status', 'done').limit(500),
  ]);
  if (rows.error) throw rows.error;
  if (tasks.error) throw tasks.error;
  return { rows: rows.data, tasks: tasks.data };
}

export function BlockersScreen({ profile, subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState({ text: '', error: false });
  const directory = useDirectory();

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadBlockers().then(
      (data) => { if (!stopped) setState({ status: 'ready', ...data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  const heading = html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Bekleyen işler</h1></header>`;
  if (state.status === 'loading' || directory.status === 'loading') return html`${heading}<p class="muted" role="status">Bekleyen işler yükleniyor…</p>`;
  if (state.status === 'error' || directory.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">Bekleyen işler okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const now = new Date();
  const today = istanbulDate(now);
  const names = nameMap(directory.list);
  const teamName = (slug) => subteamNames[slug] || slug;
  const blockers = groupBlockers(state.rows, names);
  const handover = handoverNeeded(state.tasks, directory.list);
  const week = weekDeadlines(state.tasks, now);
  const activeIds = new Set(directory.list.map((member) => member.id));

  async function remind(group) {
    setMessage({ text: '', error: false });
    const { error } = await supabase.rpc('remind_task', { p_task: group.blockingTaskId });
    setMessage(error
      ? { text: errorText(error), error: true }
      : { text: `${group.blockingOwnerName || 'Sorumlu'} için hatırlatma gönderildi: ${group.blockingTitle}`, error: false });
  }

  return html`
    ${heading}
    <section class="card" aria-labelledby="blk-blocking">
      <h2 class="card-title" id="blk-blocking">Başka ekibi durduran işler</h2>
      ${blockers.length === 0 && html`<p class="card-text muted">Şu an başka ekibi durduran iş yok.</p>`}
      <ul class="row-list">
        ${blockers.map((group) => html`
          <li class="row" key=${group.blockingTaskId}>
            <div class="row-main">
              <span class="row-title">${group.blockingTitle}</span>
              <span class="row-meta">
                ${teamName(group.blockingSubteam)} · Sorumlu: ${group.blockingOwnerName || 'Ayrılmış üye'}
              </span>
              <span class="row-meta">
                ${group.waitingCount} iş bekliyor: ${group.waitingSubteams.map(teamName).join(', ')}
                ${group.oldestDue && html` · En eski teslim: ${dueInfo(group.oldestDue, today).dueLabel}`}
              </span>
            </div>
            ${activeIds.has(group.blockingOwnerId)
              ? html`<div class="row-actions"><button type="button" class="button button-secondary" onClick=${() => remind(group)}>Sorumluya hatırlat</button></div>`
              : html`<${StatusPill} tone="danger">Devredilmeli<//>`}
          </li>
        `)}
      </ul>
      ${message.text && html`<p class=${`form-message ${message.error ? 'is-error' : 'is-success'}`} role=${message.error ? 'alert' : 'status'}>${message.text}</p>`}
    </section>

    <section class="card" aria-labelledby="blk-handover">
      <h2 class="card-title" id="blk-handover">Devredilmeli</h2>
      ${handover.length === 0 && html`<p class="card-text muted">Sorumlusu ayrılmış açık iş yok.</p>`}
      <ul class="row-list">
        ${handover.map((task) => html`
          <li class="row" key=${task.id}>
            <div class="row-main">
              <a class="row-title" href=${`/panel/islerim/${task.id}/`}>${task.title}</a>
              <span class="row-meta">${teamName(task.subteam)} · ${statusLabel(task.status)}</span>
            </div>
            <${StatusPill} tone="danger">Devredilmeli<//>
          </li>
        `)}
      </ul>
    </section>

    <section class="card" aria-labelledby="blk-week">
      <h2 class="card-title" id="blk-week">Bu hafta teslimi olanlar</h2>
      ${week.length === 0 && html`<p class="card-text muted">Bu hafta teslimi olan iş yok.</p>`}
      <ul class="row-list">
        ${week.map((task) => {
          const info = dueInfo(task.due_date, today);
          return html`
            <li class="row" key=${task.id}>
              <div class="row-main">
                <a class="row-title" href=${`/panel/islerim/${task.id}/`}>${task.title}</a>
                <span class="row-meta">
                  ${teamName(task.subteam)} · ${names[task.owner_id] || 'Ayrılmış üye'} · ${statusLabel(task.status)}
                  <${StatusPill} tone=${info.overdue ? 'danger' : 'off'}>${info.dueLabel}<//>
                </span>
              </div>
            </li>
          `;
        })}
      </ul>
    </section>
  `;
}
