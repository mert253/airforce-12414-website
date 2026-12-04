// /panel/kaynaklar/ — the team resource shelf: links only (the file itself stays in Drive, CAD
// or GitHub). Team filter, pinned on top, owner, kind and the last-checked date; a resource not
// checked for 90 days is labelled "Kontrol edilmeli". The owner, the subteam lead and pm press
// "Kontrol ettim" to set the date to today (Istanbul). Reads and writes go through RLS.
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { Field, FormMessage } from '../components/field.js';
import { SelectField } from '../components/form-controls.js';
import { StatusPill } from '../components/status-pill.js';
import { errorText, nameMap, useDirectory } from '../lib/directory.js';
import { dayMonth, istanbulDate } from '../lib/format.js';
import { safeHttpsUrl, staleResources } from '../lib/today.js';
import {
  RESOURCE_KINDS, canCheckResource, filterResources, resourceKindLabel, validateResource,
} from '../lib/resources.js';

const COLUMNS = 'id, title, url, subteam, owner_id, pinned, last_checked_at, kind';

function AddForm({ profile, subteams, onAdded }) {
  const isAll = profile.grants.includes('pm') || profile.grants.includes('admin');
  const mine = new Set(profile.subteams.map((team) => team.slug));
  const teams = isAll ? subteams : subteams.filter((team) => mine.has(team.slug));
  const [form, setForm] = useState({ title: '', url: '', subteam: '', kind: 'other', pinned: false });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));

  async function save(event) {
    event.preventDefault();
    const found = validateResource(form);
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) {
      document.getElementById(found.title ? 'res-title' : 'res-url')?.focus();
      return;
    }
    setBusy(true);
    const { data, error: insertError } = await supabase.from('resources').insert({
      title: form.title.trim(), url: form.url.trim(), subteam: form.subteam || null, kind: form.kind,
      pinned: form.pinned, owner_id: profile.id, last_checked_at: istanbulDate(new Date()),
    }).select(COLUMNS).single();
    setBusy(false);
    if (insertError) return setError(errorText(insertError));
    setForm({ title: '', url: '', subteam: '', kind: 'other', pinned: false });
    onAdded(data);
  }

  return html`
    <details class="card">
      <summary class="card-title">Kaynak ekle</summary>
      <form onSubmit=${save} noValidate>
        <${Field} id="res-title" label="Ad" value=${form.title} onInput=${set('title')} error=${errors.title} />
        <${Field} id="res-url" label="Bağlantı" type="url" value=${form.url} onInput=${set('url')} error=${errors.url}
          hint="Yalnız https:// bağlantıları kabul edilir. Dosyanın aslı Drive, CAD ya da GitHub'da kalır." />
        <${SelectField} id="res-team" label="Ekip" value=${form.subteam} onChange=${set('subteam')}>
          <option value="">Ortak (tüm takım)</option>
          ${teams.map((team) => html`<option value=${team.slug} key=${team.slug}>${team.name}</option>`)}
        <//>
        <${SelectField} id="res-kind" label="Tür" value=${form.kind} onChange=${set('kind')}>
          ${RESOURCE_KINDS.map((kind) => html`<option value=${kind} key=${kind}>${resourceKindLabel(kind)}</option>`)}
        <//>
        <label class="choice"><input type="checkbox" checked=${form.pinned} onChange=${(event) => set('pinned')(event.currentTarget.checked)} />Üstte sabitle</label>
        <${FormMessage} error=${error} />
        <div class="row-actions">
          <button type="submit" class="button button-primary" disabled=${busy}>${busy ? 'Kaydediliyor…' : 'Ekle'}</button>
        </div>
      </form>
    </details>
  `;
}

export function ResourcesScreen({ profile, subteams = [], subteamNames = {} }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [team, setTeam] = useState('');
  const [message, setMessage] = useState('');
  const directory = useDirectory();
  const owners = nameMap(directory.list);

  useEffect(() => {
    let stopped = false;
    setState({ status: 'loading' });
    supabase.from('resources').select(COLUMNS).limit(500).then(({ data, error }) => {
      if (stopped) return;
      setState(error ? { status: 'error' } : { status: 'ready', list: data });
    });
    return () => { stopped = true; };
  }, [profile.id, attempt]);

  async function check(item) {
    setMessage('');
    const today = istanbulDate(new Date());
    const { error } = await supabase.from('resources').update({ last_checked_at: today }).eq('id', item.id);
    if (error) return setMessage(errorText(error));
    setState((current) => ({ ...current, list: current.list.map((row) => (row.id === item.id ? { ...row, last_checked_at: today } : row)) }));
    setMessage(`${item.title} kontrol edildi olarak işaretlendi.`);
  }

  const heading = html`<header class="screen-heading"><h1 class="screen-title" tabindex="-1">Kaynaklar</h1></header>`;
  if (state.status === 'loading') return html`${heading}<p class="muted" role="status">Kaynaklar yükleniyor…</p>`;
  if (state.status === 'error') {
    return html`
      ${heading}
      <section class="card" role="alert">
        <p class="card-text">Kaynaklar okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>
    `;
  }

  const now = new Date();
  const stale = new Set(staleResources(state.list, now).map((item) => item.id));
  const shown = filterResources(state.list, team);

  function clearTeamFilter() {
    setTeam('');
    document.getElementById('res-filter')?.focus();
  }
  return html`
    ${heading}
    <${SelectField} id="res-filter" label="Ekip filtresi" value=${team} onChange=${setTeam}>
      <option value="">Tüm kaynaklar</option>
      <option value="ortak">Ortak</option>
      ${subteams.map((item) => html`<option value=${item.slug} key=${item.slug}>${item.name}</option>`)}
    <//>
    ${shown.length === 0 && state.list.length === 0 && html`
      <section class="card"><p class="card-text muted">Henüz kaynak eklenmemiş. Aşağıdaki "Kaynak ekle" bölümünden ilk bağlantıyı ekleyebilirsiniz.</p></section>`}
    ${shown.length === 0 && state.list.length > 0 && html`
      <section class="card">
        <p class="card-text muted" role="status">Seçtiğiniz filtreye uygun kaynak yok. Hepsini görmek için filtreyi temizleyin.</p>
        <button type="button" class="button button-secondary" onClick=${clearTeamFilter}>Filtreyi temizle</button>
      </section>`}
    ${shown.length > 0 && html`
      <ul class="row-list card">
        ${shown.map((item) => html`
          <li class="row" key=${item.id}>
            <div class="row-main">
              <a class="row-title" href=${safeHttpsUrl(item.url) || undefined} target="_blank" rel="noopener noreferrer">${item.title}</a>
              <span class="row-meta">
                ${item.pinned && html`<${StatusPill} tone="neutral">Sabit<//> `}
                ${resourceKindLabel(item.kind)} · ${item.subteam ? (subteamNames[item.subteam] || item.subteam) : 'Ortak'}
                · Sahibi: ${owners[item.owner_id] || 'Ayrılmış üye'}
              </span>
              <span class="row-meta">
                Son kontrol: ${item.last_checked_at ? dayMonth(item.last_checked_at) : 'yok'}
                ${stale.has(item.id) && html` <${StatusPill} tone="warn">Kontrol edilmeli<//>`}
              </span>
            </div>
            ${canCheckResource(item, profile) && html`
              <div class="row-actions">
                <button type="button" class="button button-secondary" onClick=${() => check(item)}>Kontrol ettim</button>
              </div>`}
          </li>
        `)}
      </ul>`}
    <p class="sr-status" role="status">${message}</p>
    <${AddForm} profile=${profile} subteams=${subteams} onAdded=${(row) => setState((current) => ({ ...current, list: [...current.list, row] }))} />
  `;
}
