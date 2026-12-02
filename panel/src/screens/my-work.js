// /panel/islerim/ — My Work. Tabs: assigned to me, helping, and (leads, pm, admin) my team.
// Rows link to /panel/islerim/<id>/. A waiting task whose dependencies are done shows
// "Beklenen iş tamamlandı · Başla"; nothing changes status by itself.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { StatusPill } from '../components/status-pill.js';
import { SelectField } from '../components/form-controls.js';
import { useDirectory, nameMap, errorText } from '../lib/directory.js';
import { dueInfo } from '../lib/today.js';
import { istanbulDate } from '../lib/format.js';
import {
  STATUSES, canCreateTasks, canManageTask, filterByStatus, statusLabel, taskTabs, unblockedIds,
} from '../lib/tasks.js';

const TAB_LABELS = { mine: 'Bana atanan', helping: 'Yardım ettiğim', team: 'Ekibim' };

async function loadWork() {
  const [tasks, edges] = await Promise.all([
    supabase.from('tasks')
      .select('id, title, status, due_date, subteam, owner_id, waiting_on_subteam, task_helpers(member_id)')
      .order('due_date', { nullsFirst: false }).limit(500),
    supabase.from('task_dependencies').select('task_id, depends_on').limit(2000),
  ]);
  if (tasks.error) throw tasks.error;
  if (edges.error) throw edges.error;
  return {
    tasks: tasks.data.map(({ task_helpers: helpers, ...task }) => ({ ...task, helper_ids: (helpers || []).map((item) => item.member_id) })),
    edges: edges.data.map((row) => [row.task_id, row.depends_on]),
  };
}

export function MyWorkScreen({ profile, subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState('mine');
  const [filter, setFilter] = useState('active');
  const [message, setMessage] = useState('');
  const directory = useDirectory();
  const names = nameMap(directory.list);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadWork().then(
      (data) => { if (!stopped) setState({ status: 'ready', ...data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [attempt]);

  async function start(task) {
    setMessage('');
    const { error } = await supabase.from('tasks').update({ status: 'in_progress' }).eq('id', task.id);
    if (error) return setMessage(errorText(error));
    setState((current) => ({ ...current, tasks: current.tasks.map((item) => (item.id === task.id ? { ...item, status: 'in_progress' } : item)) }));
    setMessage(`${task.title} işi başladı.`);
  }

  const heading = html`
    <header class="screen-heading screen-heading-actions">
      <div>
        <h1 class="screen-title" tabindex="-1">İşlerim</h1>
      </div>
      ${canCreateTasks(profile) && html`<a class="button button-primary" href="/panel/islerim/yeni/">Görev ekle</a>`}
    </header>
  `;
  if (state.status === 'loading') return html`${heading}<p class="muted" role="status">İşleriniz yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">İşleriniz okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const tabs = taskTabs(state.tasks, profile);
  const visibleTabs = Object.keys(TAB_LABELS).filter((key) => tabs[key]);
  const current = tabs[tab] ? tab : 'mine';
  const base = filter === 'active' ? tabs[current].filter((task) => task.status !== 'done') : filterByStatus(tabs[current], filter);
  const today = istanbulDate(new Date());
  const ready = unblockedIds(state.tasks, state.edges);
  const list = [...base].sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1);

  return html`
    ${heading}
    <div class="row-actions" role="group" aria-label="Görev listesi">
      ${visibleTabs.map((key) => html`
        <button type="button" class=${`button ${key === current ? 'button-primary' : 'button-secondary'}`}
          aria-pressed=${key === current} onClick=${() => setTab(key)}>${TAB_LABELS[key]} (${tabs[key].length})</button>
      `)}
    </div>
    <${SelectField} id="work-filter" label="Durum" value=${filter} onChange=${setFilter}>
      <option value="active">Açık işler</option>
      <option value="">Tümü</option>
      ${STATUSES.map((status) => html`<option value=${status}>${statusLabel(status)}</option>`)}
    <//>
    <p class="sr-status" role="status">${message}</p>
    <section class="card" aria-label=${TAB_LABELS[current]}>
      ${list.length === 0
        ? html`
          <div class="work-empty">
            <p class="card-text muted">${tabs[current].length > 0
              ? 'Seçili duruma uyan iş yok.'
              : current === 'mine' ? 'Size atanmış iş yok.' : 'Bu listede iş yok.'}</p>
            ${filter !== '' && tabs[current].length > 0 && html`
              <button type="button" class="button button-secondary" onClick=${() => setFilter('')}>Tüm durumları göster</button>`}
            ${tabs[current].length === 0 && current !== 'mine' && html`
              <button type="button" class="button button-secondary" onClick=${() => setTab('mine')}>Bana atanan işlere dön</button>`}
          </div>`
        : html`
          <ul class="row-list">
            ${list.map((task) => {
              const due = task.status === 'done' ? { overdue: false, dueLabel: '' } : dueInfo(task.due_date, today);
              return html`
                <li class="row" key=${task.id}>
                  <div class="row-main">
                    <a class="row-title" href=${`/panel/islerim/${task.id}/`}>${task.title}</a>
                    <span class="row-meta">
                      <${StatusPill} tone=${task.status === 'waiting' ? 'warn' : task.status === 'done' ? 'ok' : 'neutral'}>${statusLabel(task.status)}<//>
                      ${due.dueLabel && html` <${StatusPill} tone=${due.overdue ? 'danger' : 'off'}>${due.dueLabel}<//>`}
                    </span>
                    <span class="row-meta">${subteamNames[task.subteam] || task.subteam}${current === 'mine' ? '' : ` · ${names[task.owner_id] || 'Sorumlu'}`}</span>
                  </div>
                  ${ready.has(task.id) && !(task.owner_id === profile.id || canManageTask(task, profile)) && html`
                    <span class="row-meta">Beklenen iş tamamlandı.</span>`}
                  ${ready.has(task.id) && (task.owner_id === profile.id || canManageTask(task, profile)) && html`
                    <div class="row-actions">
                      <button type="button" class="button button-primary" onClick=${() => start(task)}>Beklenen iş tamamlandı · Başla</button>
                    </div>`}
                </li>
              `;
            })}
          </ul>`}
    </section>
  `;
}
