// /panel/uyeler/ — admin only: add members with a first password, set passwords, and manage
// members (status, grants, subteams). The server checks every action again.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { apiFetch } from '../lib/api.js';
import { Field, FormMessage } from '../components/field.js';
import { StatusPill } from '../components/status-pill.js';
import { ConfirmDialog } from '../components/confirm-dialog.js';

export const GRANT_LABELS = {
  author: 'Yazar',
  publisher: 'Yayın sorumlusu',
  pm: 'Kaptan / proje yönetimi',
  mentor: 'Mentor',
  media: 'Medya sorumlusu',
  admin: 'Yönetici',
};
const GRANTS = Object.keys(GRANT_LABELS);
const EMPTY_MEMBER = { email: '', displayName: '', password: '', passwordAgain: '', subteams: [], grants: [] };

const subteamName = (subteams, slug) => subteams.find((item) => item.slug === slug)?.name || slug;

function SubteamPicker({ idPrefix, subteams, value, onChange }) {
  const selected = (slug) => value.find((item) => item.slug === slug);
  const toggle = (slug, on) => onChange(on
    ? [...value, { slug, isLead: false }].sort((a, b) => subteams.findIndex((s) => s.slug === a.slug) - subteams.findIndex((s) => s.slug === b.slug))
    : value.filter((item) => item.slug !== slug));
  const lead = (slug, isLead) => onChange(value.map((item) => (item.slug === slug ? { ...item, isLead } : item)));
  return html`
    <fieldset class="choice-group">
      <legend class="field-label">Alt ekipler</legend>
      ${subteams.map((subteam) => {
        const entry = selected(subteam.slug);
        return html`
          <div class="choice-row">
            <label class="choice"><input type="checkbox" checked=${Boolean(entry)}
              onChange=${(event) => toggle(subteam.slug, event.currentTarget.checked)} />${subteam.name}</label>
            <label class="choice choice-secondary"><input type="checkbox" checked=${Boolean(entry?.isLead)} disabled=${!entry}
              id=${`${idPrefix}-lead-${subteam.slug}`}
              onChange=${(event) => lead(subteam.slug, event.currentTarget.checked)} />${subteam.name} lideri</label>
          </div>
        `;
      })}
    </fieldset>
  `;
}

function GrantPicker({ value, onChange }) {
  const toggle = (grant, on) => onChange(on
    ? GRANTS.filter((item) => item === grant || value.includes(item))
    : value.filter((item) => item !== grant));
  return html`
    <fieldset class="choice-group">
      <legend class="field-label">Yetkiler</legend>
      <div class="choice-grid">
        ${GRANTS.map((grant) => html`
          <label class="choice"><input type="checkbox" checked=${value.includes(grant)}
            onChange=${(event) => toggle(grant, event.currentTarget.checked)} />${GRANT_LABELS[grant]}</label>
        `)}
      </div>
    </fieldset>
  `;
}

function AddMemberForm({ subteams, onCreated }) {
  const [form, setForm] = useState(EMPTY_MEMBER);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const update = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(null);
    if (form.password !== form.passwordAgain) {
      setError('Şifreler aynı değil.');
      return;
    }
    setBusy(true);
    try {
      const member = await apiFetch('/api/panel/members', {
        method: 'POST',
        body: {
          email: form.email.trim(), displayName: form.displayName.trim(), password: form.password,
          subteams: form.subteams, grants: form.grants,
        },
      });
      setSuccess(`${member.displayName} eklendi. ${member.email} adresi ve belirlediğiniz şifreyle giriş yapabilir.`);
      setForm(EMPTY_MEMBER);
      onCreated(member);
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }

  return html`
    <form class="card stack" aria-label="Üye ekle" onSubmit=${submit} noValidate>
      <h2 class="card-title">Üye ekle</h2>
      <${Field} id="member-email" label="E-posta" type="email" autocomplete="off" required
        value=${form.email} onInput=${update('email')} />
      <${Field} id="member-name" label="Ad soyad" autocomplete="off" required maxLength=${80}
        value=${form.displayName} onInput=${update('displayName')} />
      <${Field} id="member-password" label="Şifre" type="password" autocomplete="new-password" required
        hint="En az 10 karakter. Üyeye kendiniz iletin." value=${form.password} onInput=${update('password')} />
      <${Field} id="member-password-again" label="Şifre (tekrar)" type="password" autocomplete="new-password" required
        value=${form.passwordAgain} onInput=${update('passwordAgain')} />
      <${SubteamPicker} idPrefix="member" subteams=${subteams} value=${form.subteams} onChange=${update('subteams')} />
      <${GrantPicker} value=${form.grants} onChange=${update('grants')} />
      <${FormMessage} error=${error} success=${success} />
      <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
        Üyeyi ekle
      </button>
    </form>
  `;
}

function PasswordEditor({ member, idPrefix, onDone }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    if (password !== again) {
      setError('Şifreler aynı değil.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/panel/member-password', { method: 'POST', body: { memberId: member.id, password } });
      onDone('Şifre değişti.');
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return html`
    <div class="row-editor stack">
      <${Field} id=${`${idPrefix}-password`} label="Yeni şifre" type="password" autocomplete="new-password"
        hint="En az 10 karakter." value=${password} onInput=${setPassword} />
      <${Field} id=${`${idPrefix}-password-again`} label="Yeni şifre (tekrar)" type="password" autocomplete="new-password"
        value=${again} onInput=${setAgain} />
      <${FormMessage} error=${error} />
      <div class="row-actions">
        <button type="button" class="button button-primary" disabled=${busy} onClick=${save}>Şifreyi kaydet</button>
        <button type="button" class="button button-secondary" disabled=${busy} onClick=${() => onDone(null)}>Vazgeç</button>
      </div>
    </div>
  `;
}

function MemberRow({ member, subteams, selfId, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [settingPassword, setSettingPassword] = useState(false);
  const [notice, setNotice] = useState(null);
  const [draft, setDraft] = useState({ grants: member.grants, subteams: member.subteams });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmSelf, setConfirmSelf] = useState(false);
  const nameId = `member-${member.id}`;
  const active = member.status === 'active';
  const self = member.id === selfId;
  const editButton = useRef(null);
  const passwordButton = useRef(null);
  const returnTo = useRef(null);
  // Closing an editor gives the focus back to the button that opened it.
  useEffect(() => {
    if (editing || settingPassword || !returnTo.current) return;
    returnTo.current.current?.focus();
    returnTo.current = null;
  }, [editing, settingPassword]);

  // Closing one's own account locks the admin out of the panel: ask first.
  function toggleStatus() {
    if (active && self) setConfirmSelf(true);
    else patch({ status: active ? 'inactive' : 'active' });
  }

  async function patch(body) {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch('/api/panel/members', { method: 'PATCH', body: { memberId: member.id, ...body } });
      onSaved(updated);
      setEditing(false);
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }

  function startEdit() {
    setDraft({ grants: member.grants, subteams: member.subteams });
    setError(null);
    returnTo.current = editButton;
    setEditing(true);
  }

  return html`
    <li class="row">
      <div class="row-main">
        <p class="row-title" id=${nameId}>${member.displayName}${self ? ' (siz)' : ''}</p>
        <p class="row-meta">${member.email}</p>
        <p class="row-meta">
          <${StatusPill} tone=${active ? 'ok' : 'off'}>${active ? 'Etkin' : 'Etkin değil'}<//>
          ${' '}${member.subteams.map((item) => `${subteamName(subteams, item.slug)}${item.isLead ? ' (lider)' : ''}`).join(', ') || 'Alt ekip yok'}
        </p>
        <p class="row-meta">${member.grants.map((grant) => GRANT_LABELS[grant] || grant).join(', ') || 'Ek yetki yok'}</p>
      </div>
      ${settingPassword && html`<${PasswordEditor} member=${member} idPrefix=${nameId}
        onDone=${(message) => { setSettingPassword(false); setNotice(message); }} />`}
      ${!settingPassword && (editing
        ? html`
          <div class="row-editor stack">
            <${SubteamPicker} idPrefix=${nameId} subteams=${subteams} value=${draft.subteams}
              onChange=${(value) => setDraft((current) => ({ ...current, subteams: value }))} />
            <${GrantPicker} value=${draft.grants} onChange=${(value) => setDraft((current) => ({ ...current, grants: value }))} />
            <div class="row-actions">
              <button type="button" class="button button-primary" disabled=${busy}
                onClick=${() => patch({ grants: draft.grants, subteams: draft.subteams })}>Kaydet</button>
              <button type="button" class="button button-secondary" disabled=${busy} onClick=${() => setEditing(false)}>Vazgeç</button>
            </div>
          </div>
        `
        : html`
          <div class="row-actions">
            <button type="button" class="button button-secondary" ref=${editButton} aria-describedby=${nameId} onClick=${startEdit}>Düzenle</button>
            <button type="button" class="button button-secondary" aria-describedby=${nameId} disabled=${busy}
              onClick=${toggleStatus}>${active ? 'Kapat' : 'Aç'}</button>
            <button type="button" class="button button-secondary" ref=${passwordButton} aria-describedby=${nameId}
              onClick=${() => { setNotice(null); returnTo.current = passwordButton; setSettingPassword(true); }}>Şifre belirle</button>
          </div>
        `)}
      <${FormMessage} error=${error} success=${notice} />
      <${ConfirmDialog} open=${confirmSelf} title="Kendi hesabınızı kapatın" confirmLabel="Kapat" destructive
        busy=${busy} onClose=${() => setConfirmSelf(false)}
        onConfirm=${() => { setConfirmSelf(false); patch({ status: 'inactive' }); }}>
        <p>Kendi hesabınızı kapatırsanız panele giremezsiniz. Devam edilsin mi?</p>
      <//>
    </li>
  `;
}

export function MembersScreen({ profile, subteams }) {
  const [members, setMembers] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoadError(null);
    apiFetch('/api/panel/members').then(setMembers).catch((failure) => setLoadError(failure.message));
  }, [attempt]);

  const added = (member) => setMembers((list) => [...(list || []), member]
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr')));
  const saved = (updated) => setMembers((list) => list.map((item) => (item.id === updated.id ? updated : item)));

  return html`
    <header class="screen-heading">
      <h1 class="screen-title" tabindex="-1">Üyeler</h1>
    </header>
    ${loadError && html`
      <section class="card" role="alert">
        <p class="card-text">${loadError}</p>
        <button type="button" class="button button-primary" onClick=${() => setAttempt((n) => n + 1)}>Tekrar dene</button>
      </section>`}
    <div class="members-layout">
      <div class="members-side">
        <${AddMemberForm} subteams=${subteams} onCreated=${added} />
      </div>
      <section class="card stack members-main" aria-labelledby="members-heading">
        <h2 class="card-title" id="members-heading">Takım üyeleri</h2>
        ${members === null && !loadError && html`<p class="card-text muted" role="status">Üyeler yükleniyor…</p>`}
        ${members && html`
          <ul class="row-list">
            ${members.map((member) => html`
              <${MemberRow} key=${member.id} member=${member} subteams=${subteams} selfId=${profile.id}
                onSaved=${saved} />
            `)}
          </ul>
        `}
      </section>
    </div>
  `;
}
