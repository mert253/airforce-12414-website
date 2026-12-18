// The navy frame around the screens shown before the panel opens (login, status messages).
// The identity header is text only: the team name and one line of audience copy.
import { html } from 'htm/preact';

export function AuthLayout({ title, children }) {
  return html`
    <main class="auth-screen" id="main">
      <header class="auth-identity">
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
