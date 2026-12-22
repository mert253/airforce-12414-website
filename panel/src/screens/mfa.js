// The second step of an admin's sign-in, shown between the password and the panel.
// On success Supabase upgrades the session and the session listener opens the panel.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { reloadSession } from '../lib/session.js';
import { MFA_ERRORS, factorIsStale, groupSecret, mfaErrorMessage, parseCode, qrImage } from '../lib/mfa.js';
import { Field, FormMessage } from '../components/field.js';
import { AuthLayout } from '../components/auth-layout.js';

const focusCode = () => document.getElementById('mfa-code')?.focus();

function CodeForm({ factorId }) {
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const digits = parseCode(code);
    setError(null);
    setInvalid(digits ? null : MFA_ERRORS.format);
    if (!digits) return focusCode();
    setBusy(true);
    let failure = null;
    try {
      ({ error: failure } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: digits }));
    } catch (caught) {
      failure = caught || {};
    }
    setBusy(false);
    if (!failure) return;
    if (factorIsStale(failure)) return reloadSession();
    setError(mfaErrorMessage(failure));
    setCode('');
    focusCode();
  }

  return html`
    <form class="auth-form" onSubmit=${submit} noValidate>
      <${Field} id="mfa-code" label="Doğrulama kodu" type="text" inputmode="numeric" autocomplete="one-time-code"
        maxlength="7" required error=${invalid} value=${code} onInput=${setCode} />
      <${FormMessage} error=${error} />
      <button type="submit" class="button button-primary" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
        ${busy ? 'Doğrulanıyor…' : 'Doğrula'}
      </button>
    </form>
  `;
}

export function MfaCodeScreen({ factorId, onLeave }) {
  useEffect(focusCode, []);
  return html`
    <${AuthLayout} title="İki adımlı doğrulama">
      <p class="auth-lead">Telefonunuzdaki doğrulama uygulamasında görünen 6 haneli kodu yazın.</p>
      <${CodeForm} factorId=${factorId} />
      <button type="button" class="button button-ghost" onClick=${onLeave}>Çıkış yap</button>
      <p class="auth-note">Telefonunuza ulaşamıyorsanız Supabase hesabının sahibiyle görüşün.</p>
    <//>
  `;
}

export function MfaSetupScreen({ onLeave }) {
  const [factor, setFactor] = useState(null);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);

  async function enroll() {
    if (running.current) return;
    running.current = true;
    setFailed(false);
    try {
      // A setup that was left halfway keeps its name reserved; clear it before starting again.
      const listed = await supabase.auth.mfa.listFactors();
      if (listed.error) throw listed.error;
      for (const old of listed.data.all.filter((item) => item.status !== 'verified')) {
        const removed = await supabase.auth.mfa.unenroll({ factorId: old.id });
        if (removed.error && !factorIsStale(removed.error)) throw removed.error;
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp', friendlyName: 'Panel', issuer: 'AIR FORCE 12414 Panel',
      });
      if (error) throw error;
      setFactor({ id: data.id, qr: qrImage(data.totp.qr_code), secret: data.totp.secret });
    } catch (error) {
      if (factorIsStale(error)) reloadSession();
      else setFailed(true);
    } finally {
      running.current = false;
    }
  }
  useEffect(() => { enroll(); }, []);

  return html`
    <${AuthLayout} title="İki adımlı doğrulamayı kurun">
      <p class="auth-lead">Yönetici hesapları şifreden sonra telefondaki bir uygulamanın koduyla açılır. Kurulum bir kez yapılır.</p>
      ${failed && html`
        <${FormMessage} error="Kurulum başlatılamadı. Bağlantınızı kontrol edip tekrar deneyin." />
        <button type="button" class="button button-primary" onClick=${enroll}>Tekrar dene</button>
      `}
      ${!failed && !factor && html`<p role="status">QR kodu hazırlanıyor…</p>`}
      ${!failed && factor && html`
        <ol class="mfa-steps">
          <li>Telefonunuzda bir doğrulama uygulaması açın (Google Authenticator, Microsoft Authenticator ya da benzeri).</li>
          <li>
            Uygulamada hesap ekleyip bu QR kodunu okutun.
            <img class="mfa-qr" src=${factor.qr} width="200" height="200" alt="Doğrulama uygulaması için QR kodu" />
            <details class="mfa-secret">
              <summary>QR kodunu okutamıyorum</summary>
              <p>Uygulamaya bu anahtarı elle girin: <code>${groupSecret(factor.secret)}</code></p>
            </details>
          </li>
          <li>Uygulamada görünen 6 haneli kodu yazın.</li>
        </ol>
        <${CodeForm} factorId=${factor.id} />
      `}
      <button type="button" class="button button-ghost" onClick=${onLeave}>Çıkış yap</button>
    <//>
  `;
}
