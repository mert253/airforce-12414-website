// /panel/islerim/ — My Work. Tabs: assigned to me, helping, and (leads, pm, admin) my team.
// Rows link to /panel/islerim/<id>/. A waiting task whose dependencies are done shows
// "Beklenen iş tamamlandı · Başla"; nothing changes status by itself.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { StatusPill } from '../components/status-pill.js';
import { SelectField } from '../components/form-controls.js';
import { useDirectory, nameMap, errorText } from '../lib/directory.js';
import { dueInfo } from '../lib/today.js';
import { istanbulDate } from '../lib/format.js';
import {
  STATUSES, canCreateTasks, canManageTask, overdueCount, selectTasks, statusLabel, taskTabs, unblockedIds,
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
  const [query, setQuery] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const searchRef = useRef(null);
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
  const today = istanbulDate(new Date());
  const ready = unblockedIds(state.tasks, state.edges);
  const options = { tab: current, status: filter, query };
  const list = selectTasks(state.tasks, profile, { ...options, overdueToday: overdueOnly ? today : '' });
  const lateCount = overdueOnly ? list.length : overdueCount(list, today);
  const filtered = query.trim() !== '' || filter !== 'active' || overdueOnly;
  const clear = () => { setQuery(''); setFilter('active'); setOverdueOnly(false); searchRef.current?.focus(); };

  return html`
    ${heading}
    <section class="card work-filters" aria-label="Filtre">
      <div class="work-tabs" role="group" aria-label="Görev listesi">
        ${visibleTabs.map((key) => html`
          <button type="button" class=${`button ${key === current ? 'button-primary' : 'button-secondary'}`}
            aria-pressed=${key === current} onClick=${() => setTab(key)}>${TAB_LABELS[key]} (${tabs[key].length})</button>
        `)}
      </div>
      <div class="work-filter-fields">
        <div class="field">
          <label class="field-label" for="work-search">Başlıkta ara</label>
          <input class="field-input" id="work-search" ref=${searchRef} type="search" name="work-search" autocomplete="off" value=${query}
            onInput=${(event) => setQuery(event.currentTarget.value)} />
        </div>
        <${SelectField} id="work-filter" label="Durum" value=${filter} onChange=${setFilter}>
          <option value="active">Açık işler</option>
          <option value="">Tümü</option>
          ${STATUSES.map((status) => html`<option value=${status}>${statusLabel(status)}</option>`)}
        <//>
      </div>
      <div class="work-filter-foot">
        <button type="button" class=${`button ${overdueOnly ? 'button-primary' : 'button-secondary'}`}
          aria-pressed=${overdueOnly} onClick=${() => setOverdueOnly((value) => !value)}>Gecikmiş (${lateCount})</button>
        <p class="card-text muted work-count" role="status">${list.length} iş listeleniyor</p>
        ${filtered && html`<button type="button" class="button button-secondary" onClick=${clear}>Filtreyi temizle</button>`}
      </div>
    </section>
    <p class="sr-status" role="status">${message}</p>
    <section class="card" aria-label=${TAB_LABELS[current]}>
      ${list.length === 0
        ? html`
          <div class="work-empty">
            <p class="card-text muted">${tabs[current].length > 0
              ? overdueOnly ? 'Seçili filtrelere uyan gecikmiş iş yok.' : 'Aramanıza ve seçili duruma uyan iş yok. Aramayı kısaltın ya da filtreyi temizleyin.'
              : current === 'mine' ? 'Size atanmış iş yok.' : 'Bu listede iş yok.'}</p>
            ${filter !== '' && query.trim() === '' && tabs[current].length > 0 && html`
              <button type="button" class="button button-secondary" onClick=${() => setFilter('')}>Tüm durumları göster</button>`}
            ${tabs[current].length === 0 && current !== 'mine' && html`
              <button type="button" class="button button-secondary" onClick=${() => setTab('mine')}>Bana atanan işlere dön</button>`}
          </div>`
        : html`
          <ul class="row-list work-list">
            ${list.map((task) => {
              const due = task.status === 'done' ? { overdue: false, dueLabel: '' } : dueInfo(task.due_date, today);
              return html`
                <li class=${`row${due.overdue ? ' is-overdue' : ''}`} key=${task.id}>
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
