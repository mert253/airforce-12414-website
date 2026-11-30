// /panel/uyeler/ — admin only: open invitations (also how a password is reset), revoke pending
// ones, and manage members (status, grants, subteams). The server checks every action again.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { apiFetch } from '../lib/api.js';
import { formatIstanbul } from '../lib/format.js';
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
const EMPTY_INVITE = { email: '', displayName: '', subteams: [], grants: [] };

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

function CreatedLink({ created }) {
  const input = useRef(null);
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(created.link);
      setStatus('Bağlantı kopyalandı.');
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus('Kopyalanamadı. Bağlantı seçildi; kendiniz kopyalayın.');
    }
  }
  return html`
    <div class="created-link">
      <label class="field-label" for="invite-link">Davet bağlantısı</label>
      <input class="field-input" id="invite-link" ref=${input} readOnly value=${created.link}
        aria-describedby="invite-link-note" onFocus=${(event) => event.currentTarget.select()} />
      <p class="field-hint" id="invite-link-note">
        <strong>Bu bağlantı yalnız şimdi görünür.</strong>
        ${' '}${created.email} adresine iletin. Son geçerlilik: ${formatIstanbul(created.expiresAt, 'datetime')}.
      </p>
      <button type="button" class="button button-primary" onClick=${copy}>Bağlantıyı kopyala</button>
      <p class="sr-status" role="status" aria-live="polite">${status}</p>
    </div>
  `;
}

function InviteForm({ subteams, prefill, onCreated }) {
  const [form, setForm] = useState(prefill || EMPTY_INVITE);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const update = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      const result = await apiFetch('/api/panel/invitations', {
        method: 'POST',
        body: { email: form.email.trim(), displayName: form.displayName.trim(), subteams: form.subteams, grants: form.grants },
      });
      setCreated({ ...result, email: form.email.trim().toLowerCase() });
      setForm(EMPTY_INVITE);
      onCreated();
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }

  return html`
    <form class="card stack" aria-label="Davet aç" onSubmit=${submit} noValidate>
      <h2 class="card-title" id="invite-heading">${prefill ? 'Şifre yenileme bağlantısı' : 'Davet aç'}</h2>
      ${prefill && html`<p class="card-text">Kabul edilince ${prefill.email} adresinin şifresi değişir; alt ekip ve yetkiler bu formdakiyle yazılır.</p>`}
      <${Field} id="invite-email" label="E-posta" type="email" autocomplete="off" required
        value=${form.email} onInput=${update('email')} />
      <${Field} id="invite-name" label="Ad soyad" autocomplete="off" required maxLength=${80}
        value=${form.displayName} onInput=${update('displayName')} />
      <${SubteamPicker} idPrefix="invite" subteams=${subteams} value=${form.subteams} onChange=${update('subteams')} />
      <${GrantPicker} value=${form.grants} onChange=${update('grants')} />
      <${FormMessage} error=${error} />
      <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
        Davet bağlantısı oluştur
      </button>
      ${created && html`<${CreatedLink} created=${created} />`}
    </form>
  `;
}

function PendingInvitations({ invitations, subteams, onRevoked }) {
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  async function revoke(invitation) {
    setBusyId(invitation.id);
    setError(null);
    try {
      await apiFetch(`/api/panel/invitations?id=${encodeURIComponent(invitation.id)}`, { method: 'DELETE' });
      onRevoked();
    } catch (failure) {
      setError(failure.message);
    }
    setBusyId(null);
  }
  return html`
    <section class="card stack" aria-labelledby="pending-heading">
      <h2 class="card-title" id="pending-heading">Bekleyen davetler</h2>
      <${FormMessage} error=${error} />
      ${invitations.length === 0
        ? html`<p class="card-text muted">Bekleyen davet yok.</p>`
        : html`
          <ul class="row-list">
            ${invitations.map((invitation) => html`
              <li class="row">
                <div class="row-main">
                  <p class="row-title" id=${`invite-${invitation.id}`}>${invitation.displayName}</p>
                  <p class="row-meta">${invitation.email}</p>
                  <p class="row-meta">
                    ${invitation.subteams.map((item) => subteamName(subteams, item.slug)).join(', ') || 'Alt ekip yok'}
                    ${invitation.grants.length > 0 && ` · ${invitation.grants.map((grant) => GRANT_LABELS[grant] || grant).join(', ')}`}
                  </p>
                  <p class="row-meta">
                    ${invitation.expired
                      ? html`<${StatusPill} tone="off">Süresi doldu<//>`
                      : html`<${StatusPill} tone="warn">Bekliyor<//>`}
                    ${' '}Son geçerlilik: ${formatIstanbul(invitation.expiresAt, 'datetime')}
                  </p>
                </div>
                <div class="row-actions">
                  <button type="button" class="button button-secondary" disabled=${busyId === invitation.id}
                    aria-describedby=${`invite-${invitation.id}`} onClick=${() => revoke(invitation)}>İptal et</button>
                </div>
              </li>
            `)}
          </ul>
        `}
    </section>
  `;
}

function MemberRow({ member, subteams, selfId, onSaved, onResetLink }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ grants: member.grants, subteams: member.subteams });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmSelf, setConfirmSelf] = useState(false);
  const nameId = `member-${member.id}`;
  const active = member.status === 'active';
  const self = member.id === selfId;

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
      ${editing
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
            <button type="button" class="button button-secondary" aria-describedby=${nameId} onClick=${startEdit}>Düzenle</button>
            <button type="button" class="button button-secondary" aria-describedby=${nameId} disabled=${busy}
              onClick=${toggleStatus}>${active ? 'Kapat' : 'Aç'}</button>
            <button type="button" class="button button-secondary" aria-describedby=${nameId}
              onClick=${() => onResetLink(member)}>Şifre yenileme bağlantısı</button>
          </div>
        `}
      <${FormMessage} error=${error} />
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
  const [invitations, setInvitations] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [prefill, setPrefill] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const formTop = useRef(null);

  const loadInvitations = () => apiFetch('/api/panel/invitations').then(setInvitations);
  const loadAll = () => Promise.all([apiFetch('/api/panel/members').then(setMembers), loadInvitations()])
    .catch((failure) => setLoadError(failure.message));

  useEffect(() => { loadAll(); }, []);

  function resetLink(member) {
    setPrefill({ email: member.email, displayName: member.displayName, subteams: member.subteams, grants: member.grants });
    setFormKey((key) => key + 1);
    requestAnimationFrame(() => {
      formTop.current?.scrollIntoView({ block: 'start' });
      document.getElementById('invite-email')?.focus();
    });
  }

  const saved = (updated) => setMembers((list) => list.map((item) => (item.id === updated.id ? updated : item)));

  return html`
    <header class="screen-heading">
      <h1 class="screen-title" tabindex="-1">Üyeler</h1>
    </header>
    ${loadError && html`<p class="form-message is-error" role="alert">${loadError}</p>`}
    <div class="members-layout">
      <div class="members-side" ref=${formTop}>
        <${InviteForm} key=${formKey} subteams=${subteams} prefill=${prefill}
          onCreated=${() => { setPrefill(null); loadInvitations().catch((failure) => setLoadError(failure.message)); }} />
        ${prefill && html`
          <button type="button" class="button button-text" onClick=${() => { setPrefill(null); setFormKey((key) => key + 1); }}>
            Yeni davete dön
          </button>
        `}
        <${PendingInvitations} invitations=${invitations} subteams=${subteams}
          onRevoked=${() => loadInvitations().catch((failure) => setLoadError(failure.message))} />
      </div>
      <section class="card stack members-main" aria-labelledby="members-heading">
        <h2 class="card-title" id="members-heading">Takım üyeleri</h2>
        ${members === null && !loadError && html`<p class="card-text muted" role="status">Üyeler yükleniyor…</p>`}
        ${members && html`
          <ul class="row-list">
            ${members.map((member) => html`
              <${MemberRow} key=${member.id} member=${member} subteams=${subteams} selfId=${profile.id}
                onSaved=${saved} onResetLink=${resetLink} />
            `)}
          </ul>
        `}
      </section>
    </div>
  `;
}
