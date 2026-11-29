// /panel/giris/ — e-mail and password. There is no reset e-mail: a new invitation resets it.
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { Field, FormMessage } from '../components/field.js';
import { AuthLayout } from '../components/auth-layout.js';

export const LOGIN_ERRORS = {
  invalid: 'E-posta ya da şifre hatalı.',
  other: 'Giriş yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
};

export function loginErrorMessage(error) {
  if (!error) return null;
  return error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message || '')
    ? LOGIN_ERRORS.invalid
    : LOGIN_ERRORS.other;
}

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setError(loginErrorMessage(authError));
    } catch {
      setError(LOGIN_ERRORS.other);
    }
    setBusy(false);
    // On success the session listener loads the profile and the app moves to /panel/.
  }

  return html`
    <${AuthLayout} title="Üye girişi">
      <form class="auth-form" onSubmit=${submit} noValidate>
        <${Field} id="login-email" label="E-posta" type="email" autocomplete="email" required
          value=${email} onInput=${setEmail} />
        <${Field} id="login-password" label="Şifre" type="password" autocomplete="current-password" required
          value=${password} onInput=${setPassword} />
        <${FormMessage} error=${error} />
        <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
          ${busy ? 'Giriş yapılıyor…' : 'Giriş yap'}
        </button>
      </form>
      <p class="auth-note">Şifrenizi unuttuysanız takım yöneticisinden yeni bir davet bağlantısı isteyin.</p>
    <//>
  `;
}
