// The navy frame around the screens shown before the panel opens (login, invite, status messages).
import { html } from 'htm/preact';

export function AuthLayout({ title, children }) {
  return html`
    <main class="auth-screen" id="main">
      <div class="auth-card">
        <p class="panel-brand">A.I.R FORCE 12414 · Takım paneli</p>
        <h1 class="auth-title" tabindex="-1">${title}</h1>
        ${children}
      </div>
    </main>
  `;
}
