// /panel/ — Bugün. Plan 02 fills it with the day's tasks and meetings.
import { html } from 'htm/preact';
import { formatIstanbul } from '../lib/format.js';

export function HomeScreen({ profile, subteamNames = {} }) {
  const today = formatIstanbul(new Date().toISOString(), 'date');
  const subteams = profile.subteams.map((item) => `${subteamNames[item.slug] || item.slug}${item.isLead ? ' (lider)' : ''}`);
  return html`
    <header class="screen-heading">
      <p class="screen-kicker">${today}</p>
      <h1 class="screen-title" tabindex="-1">Bugün</h1>
    </header>
    <section class="card" aria-labelledby="home-welcome">
      <h2 class="card-title" id="home-welcome">Merhaba, ${profile.displayName}</h2>
      ${subteams.length > 0
        ? html`<p class="card-text">Alt ekip: ${subteams.join(', ')}</p>`
        : html`<p class="card-text">Henüz bir alt ekibe eklenmediniz.</p>`}
      <p class="card-text muted">Günün işleri ve toplantılar bu ekranda görünecek.</p>
    </section>
  `;
}
