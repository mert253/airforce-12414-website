// /panel/islerim/<id>/ — one task: status buttons, evidence link, and the tasks it waits for and
// the tasks waiting for it. Changes go through RLS; the owner changes only status and evidence.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { StatusPill } from '../components/status-pill.js';
import { Field } from '../components/field.js';
import { SelectField } from '../components/form-controls.js';
import { useDirectory, nameMap, errorText } from '../lib/directory.js';
import { dueInfo, evidenceLabel, safeHttpsUrl } from '../lib/today.js';
import { istanbulDate } from '../lib/format.js';
import { allowedStatusChanges, canManageTask, mergedInto, statusLabel, validateTask } from '../lib/tasks.js';

const STEP_LABELS = {
  in_progress: 'Çalışmaya başla',
  waiting: 'Bekliyor yap',
  review: 'Kontrole gönder',
  done: 'Tamam yap',
};

async function loadTask(id) {
  const { data: task, error } = await supabase.from('tasks')
    .select('id, title, status, due_date, subteam, owner_id, done_criteria, evidence_url, waiting_on_subteam, task_helpers(member_id)')
    .eq('id', id).maybeSingle();
  if (error) throw error;
  if (!task) return null;
  const { data: edges, error: edgeError } = await supabase.from('task_dependencies')
    .select('task_id, depends_on').or(`task_id.eq.${id},depends_on.eq.${id}`);
  if (edgeError) throw edgeError;
  const otherIds = [...new Set(edges.map((edge) => (edge.task_id === id ? edge.depends_on : edge.task_id)))];
  let others = [];
  if (otherIds.length > 0) {
    const result = await supabase.from('tasks').select('id, title, status, subteam, owner_id').in('id', otherIds);
    if (result.error) throw result.error;
    others = result.data;
  }
  const byId = Object.fromEntries(others.map((item) => [item.id, item]));
  return {
    task: { ...task, helper_ids: (task.task_helpers || []).map((item) => item.member_id) },
    waitsFor: edges.filter((edge) => edge.task_id === id).map((edge) => byId[edge.depends_on]).filter(Boolean),
    waitedBy: edges.filter((edge) => edge.depends_on === id).map((edge) => byId[edge.task_id]).filter(Boolean),
  };
}

function RelatedList({ id, title, empty, items, names, subteamNames }) {
  return html`
    <section class="card" aria-labelledby=${id}>
      <h2 class="card-title" id=${id}>${title}</h2>
      ${items.length === 0
        ? html`<p class="card-text muted">${empty}</p>`
        : html`<ul class="row-list">
          ${items.map((item) => html`
            <li class="row" key=${item.id}>
              <div class="row-main">
                <a class="row-title" href=${`/panel/islerim/${item.id}/`}>${item.title}</a>
                <span class="row-meta">
                  <${StatusPill} tone=${item.status === 'done' ? 'ok' : item.status === 'waiting' ? 'warn' : 'neutral'}>${statusLabel(item.status)}<//>
                  ${' '}${subteamNames[item.subteam] || item.subteam} · ${names[item.owner_id] || 'Sorumlu'}
                </span>
              </div>
            </li>`)}
        </ul>`}
    </section>
  `;
}

export function TaskDetailScreen({ id, profile, subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [waitingOn, setWaitingOn] = useState('');
  const [evidence, setEvidence] = useState('');
  const [evidenceError, setEvidenceError] = useState('');
  const [busy, setBusy] = useState(false);
  const directory = useDirectory();
  const names = nameMap(directory.list);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    loadTask(id).then(
      (data) => {
        if (stopped) return;
        setState(data ? { status: 'ready', ...data } : { status: 'missing' });
        setEvidence(data?.task.evidence_url || '');
      },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [id, attempt]);

  const back = html`<p class="card-text"><a href="/panel/islerim/">← İşlerime dön</a></p>`;
  if (state.status === 'loading') {
    return html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Görev</h1></header><p class="muted" role="status">Görev yükleniyor…</p>`;
  }
  if (state.status === 'missing') {
    return html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Görev bulunamadı</h1></header><section class="card">${back}</section>`;
  }
  if (state.status === 'error') {
    return html`
      <header class="screen-heading"><h1 class="screen-title" tabindex="-1">Görev</h1></header>
      <section class="card" role="alert">
        <p class="card-text">Görev okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const { task, waitsFor, waitedBy } = state;
  const manager = canManageTask(task, profile);
  const openDependency = waitsFor.some((item) => item.status !== 'done');
  const unblocked = task.status === 'waiting' && waitsFor.length > 0 && !openDependency;
  const steps = allowedStatusChanges(task, profile);
  const due = task.status === 'done' ? { overdue: false, dueLabel: '' } : dueInfo(task.due_date, istanbulDate(new Date()));
  const evidenceUrl = safeHttpsUrl(task.evidence_url);
  // The owner may not edit waiting_on_subteam (only a lead does), so a reason must already exist.
  const hasReason = Boolean(task.waiting_on_subteam) || openDependency;
  const merged = mergedInto(task);
  const canEditEvidence = !merged && (manager || task.owner_id === profile.id);

  async function change(status) {
    setBusy(true);
    setMessage('');
    const patch = { status };
    if (status === 'waiting' && !hasReason) patch.waiting_on_subteam = waitingOn;
    const { error } = await supabase.from('tasks').update(patch).eq('id', task.id);
    setBusy(false);
    if (error) return setMessage(errorText(error));
    setState((current) => ({ ...current, task: { ...current.task, ...patch } }));
    setMessage(`Durum güncellendi: ${statusLabel(status)}.`);
  }

  async function saveEvidence(event) {
    event.preventDefault();
    const errors = validateTask({ ...task, evidence_url: evidence });
    setEvidenceError(errors.evidence_url || '');
    if (errors.evidence_url) return;
    setBusy(true);
    const { error } = await supabase.from('tasks').update({ evidence_url: evidence.trim() || null }).eq('id', task.id);
    setBusy(false);
    if (error) return setMessage(errorText(error));
    setState((current) => ({ ...current, task: { ...current.task, evidence_url: evidence.trim() || null } }));
    setMessage('Kanıt bağlantısı kaydedildi.');
  }

  return html`
    <header class="screen-heading screen-heading-actions">
      <div>
        <p class="screen-kicker">${subteamNames[task.subteam] || task.subteam}</p>
        <h1 class="screen-title" tabindex="-1">${task.title}</h1>
      </div>
      ${manager && html`<a class="button button-secondary" href=${`/panel/islerim/${task.id}/duzenle/`}>Düzenle</a>`}
    </header>
    ${back}
    ${merged && html`
      <section class="card" aria-labelledby="task-merged">
        <h2 class="card-title" id="task-merged">Bu görev birleştirildi</h2>
        <p class="card-text">Aynı sorunu kaydeden başka bir görevle birleştirildi. Güncel iş orada: <a href=${`/panel/islerim/${merged}/`}>Asıl göreve git</a></p>
      </section>`}
    <section class="card" aria-labelledby="task-info">
      <h2 class="card-title" id="task-info">Ayrıntılar</h2>
      <p class="row-meta">
        <${StatusPill} tone=${task.status === 'waiting' ? 'warn' : task.status === 'done' ? 'ok' : 'neutral'}>${statusLabel(task.status)}<//>
        ${due.dueLabel && html` <${StatusPill} tone=${due.overdue ? 'danger' : 'off'}>${due.dueLabel}<//>`}
      </p>
      <p class="card-text">Sorumlu: ${names[task.owner_id] || '—'}</p>
      ${task.helper_ids.length > 0 && html`<p class="card-text">Yardımcılar: ${task.helper_ids.map((helper) => names[helper] || '—').join(', ')}</p>`}
      <p class="card-text">Bitti ölçütü: ${task.done_criteria}</p>
      ${task.waiting_on_subteam && html`<p class="card-text">Bekleniyor: ${subteamNames[task.waiting_on_subteam] || task.waiting_on_subteam}</p>`}
      ${evidenceUrl && html`<p class="card-text"><a href=${evidenceUrl} target="_blank" rel="noopener noreferrer">${evidenceLabel(evidenceUrl)}</a></p>`}
    </section>

    ${unblocked && (task.owner_id === profile.id || manager) && html`
      <section class="card" aria-labelledby="task-ready">
        <h2 class="card-title" id="task-ready">Beklenen iş tamamlandı</h2>
        <p class="card-text">Beklediğiniz işler bitti. Hazır olduğunuzda başlayın; durum kendiliğinden değişmez.</p>
        <button type="button" class="button button-primary" disabled=${busy} onClick=${() => change('in_progress')}>Başla</button>
      </section>`}

    ${steps.length > 0 && html`
      <section class="card" aria-labelledby="task-status">
        <h2 class="card-title" id="task-status">Durumu değiştir</h2>
        ${steps.includes('waiting') && !hasReason && (manager
          ? html`<${SelectField} id="task-waiting-on" label="Bekleniyor: ekip" value=${waitingOn} onChange=${setWaitingOn}>
              <option value="">Ekip seçin</option>
              ${Object.entries(subteamNames).map(([slug, name]) => html`<option value=${slug}>${name}</option>`)}
            <//>`
          : html`<p class="field-hint">Bekliyor durumu için bir neden gerekir. Ekip liderinizden "Bekleniyor" alanını doldurmasını ya da bir bağımlılık eklemesini isteyin.</p>`)}
        <div class="row-actions">
          ${steps.map((status) => html`
            <button type="button" class="button button-secondary" key=${status}
              disabled=${busy || (status === 'waiting' && !hasReason && !(manager && waitingOn))}
              onClick=${() => change(status)}>${STEP_LABELS[status]}</button>`)}
        </div>
      </section>`}

    ${canEditEvidence && html`
      <section class="card" aria-labelledby="task-evidence">
        <h2 class="card-title" id="task-evidence">Kanıt</h2>
        <form onSubmit=${saveEvidence} noValidate>
          <${Field} id="task-evidence-url" label="Kanıt bağlantısı" type="url" value=${evidence} onInput=${setEvidence}
            hint="Fotoğraf, belge ya da çizim bağlantısı (https://)." error=${evidenceError} />
          <button type="submit" class="button button-secondary" disabled=${busy}>Kaydet</button>
        </form>
      </section>`}

    <${RelatedList} id="task-waits-for" title="Bu işin beklediği işler" empty="Bu iş başka işi beklemiyor."
      items=${waitsFor} names=${names} subteamNames=${subteamNames} />
    <${RelatedList} id="task-waited-by" title="Bu işi bekleyen işler" empty="Bu işi bekleyen iş yok."
      items=${waitedBy} names=${names} subteamNames=${subteamNames} />
    <p class="sr-status" role="status">${message}</p>
  `;
}
