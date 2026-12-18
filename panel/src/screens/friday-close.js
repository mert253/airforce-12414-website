// /panel/cuma/ — Cuma kapanışı, project management only. This week's missing notes, a pointer to the
// work that holds another subteam up (Bekleyen işler) and merging two tasks that record the same
// problem. The merge is public.merge_tasks (pm only, same subteam, one transaction); the duplicate
// is closed and points to the kept task.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { errorText } from '../lib/directory.js';
import { blockedCount } from '../lib/today.js';
import { missingNotes, weekLabel, weekStart } from '../lib/weeks.js';
import { SelectField } from '../components/form-controls.js';
import { ConfirmDialog } from '../components/confirm-dialog.js';

async function loadClose(week) {
  const [notes, waiting, tasks] = await Promise.all([
    supabase.from('weekly_notes').select('subteam, week_start').eq('week_start', week),
    supabase.from('cross_team_waiting').select('task_id, blocking_task_id').limit(500),
    supabase.from('tasks').select('id, title, subteam, owner_id').neq('status', 'done').order('title').limit(500),
  ]);
  const failed = [notes, waiting, tasks].find((result) => result.error);
  if (failed) throw failed.error;
  return { notes: notes.data, waiting: waiting.data, tasks: tasks.data };
}

function MergeCard({ subteams, tasks, names, onMerged }) {
  const [subteam, setSubteam] = useState('');
  const [keep, setKeep] = useState('');
  const [drop, setDrop] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const candidates = tasks.filter((task) => task.subteam === subteam);
  const title = (id) => tasks.find((task) => task.id === id)?.title || '';
  const option = (task) => html`<option value=${task.id}>${task.title} · ${names[task.owner_id] || 'Sorumlu'}</option>`;

  async function merge() {
    setBusy(true);
    setError('');
    const { error: rpcError } = await supabase.rpc('merge_tasks', { p_keep: keep, p_drop: drop });
    setBusy(false);
    if (rpcError) return setError(errorText(rpcError));
    setConfirming(false);
    setDone({ keep, title: title(keep), dropTitle: title(drop) });
    setKeep('');
    setDrop('');
    onMerged();
  }

  const ready = keep && drop && keep !== drop;
  return html`
    <section class="card stack" aria-labelledby="close-merge">
      <h2 class="card-title" id="close-merge">Aynı sorunu kaydetmiş iki görev</h2>
      <p class="card-text">Bağımlılıklar, yardımcılar ve kararlar korunacak görevde toplanır; ikinci görev kapanır ve ona giden bağlantı korunan göreve yönlendirir. Yalnız aynı ekibin görevleri birleştirilir.</p>
      <${SelectField} id="merge-subteam" label="Ekip" value=${subteam}
        onChange=${(value) => { setSubteam(value); setKeep(''); setDrop(''); setDone(null); }}>
        <option value="">Ekip seçin</option>
        ${subteams.map((team) => html`<option value=${team.slug}>${team.name}</option>`)}
      <//>
      ${subteam && candidates.length < 2 && html`<p class="field-hint" role="status">Bu ekipte birleştirilecek iki açık görev yok.</p>`}
      ${subteam && candidates.length >= 2 && html`
        <${SelectField} id="merge-keep" label="Korunacak görev" value=${keep} onChange=${setKeep}>
          <option value="">Görev seçin</option>${candidates.filter((task) => task.id !== drop).map(option)}
        <//>
        <${SelectField} id="merge-drop" label="Kapatılacak kopya görev" value=${drop} onChange=${setDrop}>
          <option value="">Görev seçin</option>${candidates.filter((task) => task.id !== keep).map(option)}
        <//>
        <div class="row-actions">
          <button type="button" class="button button-primary" disabled=${!ready} onClick=${() => setConfirming(true)}>Birleştir</button>
        </div>`}
      ${done && html`<p class="form-message is-success" role="status">
        “${done.dropTitle}” kapatıldı. <a href=${`/panel/islerim/${done.keep}/`}>${done.title}</a> görevine bakın.</p>`}
    </section>
    <${ConfirmDialog} open=${confirming} title="Görevleri birleştir" confirmLabel="Birleştir" busy=${busy} error=${error}
      onConfirm=${merge} onClose=${() => { setConfirming(false); setError(''); }}>
      <p class="card-text">“${title(drop)}” kapatılacak; bağımlılıkları ve yardımcıları “${title(keep)}” görevine geçecek. Sorumlu bilgilendirilir. Bu işlem geri alınamaz.</p>
    <//>
  `;
}

export function FridayCloseScreen({ profile, subteams = [], subteamNames = {} }) {
  const week = weekStart(new Date());
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState({});

  useEffect(() => {
    let stopped = false;
    supabase.rpc('member_directory').then(({ data }) => {
      if (!stopped && data) setNames(Object.fromEntries(data.map((member) => [member.id, member.display_name])));
    });
    return () => { stopped = true; };
  }, []);

  useEffect(() => {
    let stopped = false;
    loadClose(week).then(
      (data) => { if (!stopped) setState({ status: 'ready', ...data }); },
      () => { if (!stopped) setState({ status: 'error' }); },
    );
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  const heading = html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Cuma kapanışı</h1></header>`;
  if (state.status === 'loading') return html`${heading}<p class="muted" role="status">Cuma kapanışı yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">Cuma kapanışı okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const missing = missingNotes(subteams.map((team) => team.slug), state.notes, week);
  const blocked = blockedCount(state.waiting);
  return html`
    ${heading}
    <section class="card" aria-labelledby="close-notes">
      <h2 class="card-title" id="close-notes">Eksik notlar · ${weekLabel(week)}</h2>
      ${missing.length === 0
        ? html`<p class="card-text">Her ekip bu hafta notunu yazdı.</p>`
        : html`<ul class="row-list">${missing.map((slug) => html`
            <li class="row" key=${slug}><span class="row-title">${subteamNames[slug] || slug}</span>
              <span class="row-meta">Bu haftanın notu eksik</span></li>`)}</ul>`}
    </section>
    <section class="card home-count" aria-labelledby="close-blockers">
      <a class="home-count-link" id="close-blockers" href="/panel/bekleyen/">Başka ekibi durduran ${blocked} iş</a>
    </section>
    <${MergeCard} subteams=${subteams} tasks=${state.tasks} names=${names} onMerged=${() => setAttempt((n) => n + 1)} />
  `;
}
