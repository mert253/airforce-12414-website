// /panel/giris/ — e-mail and password. There is no reset e-mail: an admin sets a new password.
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { Field, PasswordField, FormMessage } from '../components/field.js';
import { AuthLayout } from '../components/auth-layout.js';
import { LOGIN_ERRORS, loginErrorMessage, missingFields } from '../lib/auth-errors.js';

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState({});

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const gaps = missingFields(email, password);
    setMissing(gaps);
    if (gaps.email || gaps.password) {
      setError(null);
      document.getElementById(gaps.email ? 'login-email' : 'login-password')?.focus();
      return;
    }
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
          error=${missing.email} value=${email} onInput=${setEmail} />
        <${PasswordField} id="login-password" label="Şifre" autocomplete="current-password" required
          error=${missing.password} value=${password} onInput=${setPassword} />
        <${FormMessage} error=${error} />
        <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
          ${busy ? 'Giriş yapılıyor…' : 'Giriş yap'}
        </button>
      </form>
      <p class="auth-note">Şifrenizi unuttuysanız takım yöneticisinden yeni şifre isteyin.</p>
    <//>
  `;
}
