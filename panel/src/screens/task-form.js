// /panel/islerim/yeni/ and /panel/islerim/<id>/duzenle/ — create or edit a task. Leads (for their
// subteams), pm and admin only; the insert/update policies and the cycle trigger check again.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { Field, FormMessage } from '../components/field.js';
import { ErrorSummary, FormSection, LoadError } from '../components/form-parts.js';
import { errorSummary, firstInvalidId, onlyChoice } from '../lib/form-helpers.js';
import { SelectField, TextAreaField } from '../components/form-controls.js';
import { useDirectory, errorText } from '../lib/directory.js';
import { manageableSubteams } from '../lib/meetings.js';
import { canCreateTasks, canManageTask, statusLabel, validateTask, wouldCreateCycle } from '../lib/tasks.js';

const FIELD_ORDER = ['title', 'subteam', 'owner_id', 'done_criteria', 'waiting_on_subteam'];
const FIELD_IDS = {
  title: 'task-title', subteam: 'task-subteam', owner_id: 'task-owner', done_criteria: 'task-criteria',
  waiting_on_subteam: 'task-waiting-on',
};
const EMPTY = { title: '', subteam: '', owner_id: '', due_date: '', done_criteria: '', waiting_on_subteam: '' };

async function loadForm(id) {
  const [tasks, edges] = await Promise.all([
    supabase.from('tasks').select('id, title, status, subteam, owner_id, due_date, done_criteria, waiting_on_subteam, task_helpers(member_id)').limit(500),
    supabase.from('task_dependencies').select('task_id, depends_on').limit(2000),
  ]);
  if (tasks.error) throw tasks.error;
  if (edges.error) throw edges.error;
  const task = id ? tasks.data.find((item) => item.id === id) || null : null;
  return { tasks: tasks.data, edges: edges.data.map((row) => [row.task_id, row.depends_on]), task };
}

function Dependencies({ id, tasks, edges, selected, onChange }) {
  const [query, setQuery] = useState('');
  const byId = Object.fromEntries(tasks.map((task) => [task.id, task]));
  const needle = query.trim().toLocaleLowerCase('tr');
  const results = needle
    ? tasks.filter((task) => task.id !== id && task.status !== 'done' && !selected.includes(task.id)
      && task.title.toLocaleLowerCase('tr').includes(needle)).slice(0, 8)
    : [];
  return html`
    <fieldset class="choice-group">
      <legend class="field-label">Bu iş şunları bekliyor</legend>
      ${selected.length === 0 && html`<p class="field-hint">Bağımlılık yok.</p>`}
      ${selected.map((depId) => html`
        <div class="choice-row" key=${depId}>
          <span class="card-text">${byId[depId]?.title || 'Görev'}</span>
          <button type="button" class="button button-text" onClick=${() => onChange(selected.filter((item) => item !== depId))}>
            Kaldır<span class="sr-only"> ${byId[depId]?.title}</span></button>
        </div>`)}
      <${Field} id="task-dep-search" label="Bağımlılık ara" type="search" value=${query} onInput=${setQuery}
        hint="Beklenen işin adından arayın." />
      ${needle && results.length === 0 && html`<p class="field-hint" role="status">Eşleşen iş yok.</p>`}
      ${results.map((task) => {
        const cycle = Boolean(id) && wouldCreateCycle(edges, id, task.id);
        return html`
          <div class="choice-row" key=${task.id}>
            <span class="card-text">${task.title} <span class="muted">· ${statusLabel(task.status)}</span></span>
            <button type="button" class="button button-secondary" disabled=${cycle}
              onClick=${() => onChange([...selected, task.id])}>Ekle<span class="sr-only"> ${task.title}</span></button>
            ${cycle && html`<span class="field-error">Döngü oluşturur: bu iş zaten sizi bekliyor.</span>`}
          </div>`;
      })}
    </fieldset>
  `;
}

export function TaskFormScreen({ id, profile, subteams = [] }) {
  const { route } = useLocation();
  const [state, setState] = useState({ status: 'loading' });
  const [form, setForm] = useState(EMPTY);
  const [helpers, setHelpers] = useState([]);
  const [deps, setDeps] = useState([]);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const directory = useDirectory();
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));

  useEffect(() => {
    let stopped = false;
    loadForm(id).then((data) => {
      if (stopped) return;
      if (id && !data.task) return setState({ status: 'missing' });
      if (data.task) {
        const { task } = data;
        setForm({
          title: task.title, subteam: task.subteam, owner_id: task.owner_id, due_date: task.due_date || '',
          done_criteria: task.done_criteria, waiting_on_subteam: task.waiting_on_subteam || '',
        });
        setHelpers((task.task_helpers || []).map((item) => item.member_id));
        setDeps(data.edges.filter(([from]) => from === id).map(([, to]) => to));
      }
      setState({ status: 'ready', ...data, originalHelpers: (data.task?.task_helpers || []).map((item) => item.member_id),
        originalDeps: data.edges.filter(([from]) => from === id).map(([, to]) => to) });
    }, () => { if (!stopped) setState({ status: 'error' }); });
    return () => { stopped = true; };
  }, [id, attempt]);

  const teams = manageableSubteams(profile, subteams);
  const teamKey = teams.map((team) => team.slug).join(',');
  // A lead of one team has nothing to choose: preselect it on a new task.
  useEffect(() => {
    if (id || state.status !== 'ready') return;
    setForm((current) => (current.subteam ? current : { ...current, subteam: onlyChoice(teams) }));
  }, [id, state.status, teamKey]);

  const retry = () => { setState({ status: 'loading' }); setAttempt((count) => count + 1); };
  const heading = (title) => html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">${title}</h1></header>`;
  const title = id ? 'Görevi düzenle' : 'Görev ekle';
  if (!canCreateTasks(profile)) {
    return html`${heading('Yetkiniz yok')}<section class="card"><p class="card-text">Görevleri yalnız ekip liderleri ve proje yönetimi ekler.</p></section>`;
  }
  if (state.status === 'loading') return html`${heading(title)}<p class="muted" role="status">Yükleniyor…</p>`;
  if (state.status === 'missing') return html`${heading('Görev bulunamadı')}<section class="card"><p class="card-text"><a href="/panel/islerim/">İşlerime dön</a></p></section>`;
  if (state.status === 'error') return html`${heading(title)}<${LoadError} onRetry=${retry} />`;
  if (state.task && !canManageTask(state.task, profile)) {
    return html`${heading('Yetkiniz yok')}<section class="card"><p class="card-text">Bu görevi yalnız ekibinin lideri düzenler.</p></section>`;
  }

  const members = directory.list;
  const inTeam = (member) => (member.subteams || []).some((team) => team.slug === form.subteam);
  const teamMembers = members.filter(inTeam);
  const others = members.filter((member) => !inTeam(member));
  const memberOption = (member) => html`<option value=${member.id}>${member.display_name}</option>`;

  async function save(event) {
    event.preventDefault();
    const taskStatus = state.task?.status || 'open';
    const openDependency = deps.some((dep) => state.tasks.find((item) => item.id === dep)?.status !== 'done');
    const found = validateTask({ ...form, status: taskStatus, has_open_dependency: openDependency });
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) {
      document.getElementById(firstInvalidId(found, FIELD_ORDER, FIELD_IDS))?.focus();
      return;
    }
    setBusy(true);
    const payload = {
      title: form.title.trim(), subteam: form.subteam, owner_id: form.owner_id, due_date: form.due_date || null,
      done_criteria: form.done_criteria.trim(), waiting_on_subteam: form.waiting_on_subteam || null,
    };
    let taskId = id;
    if (id) {
      const { error: updateError } = await supabase.from('tasks').update(payload).eq('id', id);
      if (updateError) { setBusy(false); return setError(errorText(updateError)); }
    } else {
      const { data, error: insertError } = await supabase.from('tasks').insert(payload).select('id').single();
      if (insertError) { setBusy(false); return setError(errorText(insertError)); }
      taskId = data.id;
    }
    const failures = [];
    const sync = async (table, column, before, after) => {
      const removed = before.filter((item) => !after.includes(item));
      const added = after.filter((item) => !before.includes(item));
      for (const item of removed) {
        const { error: deleteError } = await supabase.from(table).delete().eq('task_id', taskId).eq(column, item);
        if (deleteError) failures.push(errorText(deleteError));
      }
      for (const item of added) {
        const { error: addError } = await supabase.from(table).insert({ task_id: taskId, [column]: item });
        if (addError) failures.push(errorText(addError));
      }
    };
    await sync('task_helpers', 'member_id', state.originalHelpers, helpers.filter((item) => item !== form.owner_id));
    await sync('task_dependencies', 'depends_on', state.originalDeps, deps);
    setBusy(false);
    if (failures.length > 0) {
      return setError(`Görev kaydedildi ama bazı değişiklikler yapılamadı: ${[...new Set(failures)].join(' ')}`);
    }
    route(`/panel/islerim/${taskId}/`);
  }

  return html`
    ${heading(title)}
    <form class="card form-long" onSubmit=${save} noValidate>
      <${ErrorSummary} items=${errorSummary(errors, FIELD_ORDER, FIELD_IDS)} />
      <${FormSection} id="task-basics" title="İş ve ekip" hint="Kim, hangi ekip adına ne yapacak?">
        <${Field} id="task-title" label="Başlık" value=${form.title} onInput=${set('title')} error=${errors.title} required />
        <${SelectField} id="task-subteam" label="Ekip" value=${form.subteam} onChange=${set('subteam')} error=${errors.subteam}
          hint=${teams.length === 1 ? 'Yalnız lideri olduğunuz ekip için görev ekleyebilirsiniz.' : undefined}>
          <option value="">Ekip seçin</option>
          ${teams.map((team) => html`<option value=${team.slug}>${team.name}</option>`)}
        <//>
        <${SelectField} id="task-owner" label="Sorumlu" value=${form.owner_id} onChange=${set('owner_id')} error=${errors.owner_id}
          hint="Her görevin tek sorumlusu vardır.">
          <option value="">Sorumlu seçin</option>
          ${teamMembers.length > 0 && html`<optgroup label="Ekip üyeleri">${teamMembers.map(memberOption)}</optgroup>`}
          <optgroup label="Diğer üyeler">${others.map(memberOption)}</optgroup>
        <//>
        <fieldset class="choice-group">
          <legend class="field-label">Yardımcılar</legend>
          <div class="choice-grid">
            ${members.filter((member) => member.id !== form.owner_id).map((member) => html`
              <label class="choice" key=${member.id}><input type="checkbox" checked=${helpers.includes(member.id)}
                onChange=${(event) => setHelpers((current) => (event.currentTarget.checked ? [...current, member.id] : current.filter((item) => item !== member.id)))} />${member.display_name}</label>`)}
          </div>
        </fieldset>
      <//>
      <${FormSection} id="task-done" title="Ne zaman biter?" hint="Hedef tarih İstanbul takvim gününe göredir.">
        <${Field} id="task-due" label="Hedef tarih" type="date" value=${form.due_date} onInput=${set('due_date')} />
        <${TextAreaField} id="task-criteria" label="Bitti ölçütü" value=${form.done_criteria} onInput=${set('done_criteria')}
          error=${errors.done_criteria} hint="İş ne zaman bitmiş sayılır?" />
        <div class="form-callout">
          <p><strong>Tamamlandı sayılması için:</strong> sorumlu işi “Kontrolde” durumuna alır; ekip lideri ya da proje yönetimi
            bu ölçüte bakıp “Tamam” yapar. Ölçüt yazılmadan görev kaydedilmez.</p>
        </div>
      <//>
      <${FormSection} id="task-links" title="Bekleme ve bağımlılık" hint="İş başka birini bekliyorsa belirtin; yoksa bu bölümü boş bırakın.">
        <${SelectField} id="task-waiting-on" label="Bekleniyor: ekip" value=${form.waiting_on_subteam} onChange=${set('waiting_on_subteam')}
          error=${errors.waiting_on_subteam} hint="İş başka bir ekibi bekliyorsa seçin.">
          <option value="">Bekleyen ekip yok</option>
          ${subteams.map((team) => html`<option value=${team.slug}>${team.name}</option>`)}
        <//>
        <${Dependencies} id=${id} tasks=${state.tasks} edges=${state.edges} selected=${deps} onChange=${setDeps} />
      <//>
      <${FormMessage} error=${error} />
      <div class="form-actions">
        <button type="submit" class="button button-primary" disabled=${busy}>${busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        <a class="button button-ghost" href=${id ? `/panel/islerim/${id}/` : '/panel/islerim/'}>Vazgeç</a>
      </div>
    </form>
  `;
}
