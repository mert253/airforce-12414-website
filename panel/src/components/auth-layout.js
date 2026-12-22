// The frame around the screens shown before the panel opens (login, status messages): the team
// mark and its number, set like a robot bumper, beside the form (above it on a phone).
import { html } from 'htm/preact';

export function AuthLayout({ title, children }) {
  return html`
    <main class="auth-screen" id="main">
      <header class="auth-identity">
        <img class="auth-identity-mark" src="/assets/pegasus-800.webp" srcset="/assets/pegasus-480.webp 480w, /assets/pegasus-800.webp 800w"
          sizes="(min-width: 900px) 40vw, 168px" width="800" height="800" alt="" />
        <p class="auth-identity-name">A.I.R FORCE <span class="auth-identity-number">12414</span></p>
        <p class="auth-identity-audience">Takım üyeleri için çalışma paneli</p>
      </header>
      <div class="auth-card">
        <h1 class="auth-title" tabindex="-1">${title}</h1>
        ${children}
      </div>
    </main>
  `;
}
