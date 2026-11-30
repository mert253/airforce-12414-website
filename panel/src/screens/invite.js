// /panel/davet/?t=… — accept an invitation: e-mail + new password, then sign in.
// The token leaves the address bar at once so it does not stay in history or get shared.
import { html } from 'htm/preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { ApiError, apiFetch } from '../lib/api.js';
import { reloadSession } from '../lib/session.js';
import { Field, FormMessage } from '../components/field.js';
import { AuthLayout } from '../components/auth-layout.js';
import { LOGIN_ERRORS, loginErrorMessage } from '../lib/auth-errors.js';

const MIN_PASSWORD = 10;

export function passwordProblem(password, repeat) {
  if ([...password].length < MIN_PASSWORD) return `Şifre en az ${MIN_PASSWORD} karakter olmalı.`;
  if (password !== repeat) return 'Şifreler aynı değil.';
  return null;
}

function takeToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('t')?.trim() || '';
}

export function InviteScreen() {
  const { route } = useLocation();
  const [token] = useState(takeToken);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, '', '/panel/davet/');
  }, []);

  if (!token) {
    return html`
      <${AuthLayout} title="Daveti kabul et">
        <p class="form-message is-error" role="alert">Davet bağlantısı eksik. Bağlantıyı yeniden açın.</p>
        <p class="auth-note"><a href="/panel/giris/">Üye girişine dön</a></p>
      <//>
    `;
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const problem = passwordProblem(password, repeat);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const accepted = await apiFetch('/api/panel/accept-invite', { method: 'POST', body: { token, email: email.trim(), password } });
      const { error: authError } = await supabase.auth.signInWithPassword({ email: accepted.email, password });
      if (authError) {
        setError(loginErrorMessage(authError));
        setBusy(false);
        return;
      }
      await reloadSession();
      route('/panel/', true);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : LOGIN_ERRORS.other);
      setBusy(false);
    }
  }

  return html`
    <${AuthLayout} title="Daveti kabul et">
      <p class="auth-lead">Davet edildiğiniz e-posta adresini yazın ve panel için bir şifre belirleyin.</p>
      <form class="auth-form" onSubmit=${submit} noValidate>
        <${Field} id="invite-email" label="E-posta" type="email" autocomplete="email" required
          value=${email} onInput=${setEmail} />
        <${Field} id="invite-password" label="Şifre" type="password" autocomplete="new-password" required
          minLength=${MIN_PASSWORD} hint=${`En az ${MIN_PASSWORD} karakter.`} value=${password} onInput=${setPassword} />
        <${Field} id="invite-repeat" label="Şifre (tekrar)" type="password" autocomplete="new-password" required
          minLength=${MIN_PASSWORD} value=${repeat} onInput=${setRepeat} />
        <${FormMessage} error=${error} />
        <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
          ${busy ? 'Kabul ediliyor…' : 'Daveti kabul et'}
        </button>
      </form>
    <//>
  `;
}
