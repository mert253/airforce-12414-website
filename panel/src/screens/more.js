// /panel/diger/ — the role items in short sections, and "Yakında" for screens later plans add.
import { html } from 'htm/preact';
import { groupMore } from '../lib/nav.js';

export function MoreScreen({ menu, onSignOut }) {
  const groups = groupMore(menu.more);
  return html`
    <header class="screen-heading">
      <h1 class="screen-title" tabindex="-1">Diğer</h1>
    </header>
    ${groups.map((group) => html`
      <section class="link-section" aria-labelledby=${`more-${group.id}`} key=${group.id}>
        <h2 class="link-section-title" id=${`more-${group.id}`}>${group.label}</h2>
        <ul class="link-list">
          ${group.items.map((item) => html`<li><a class="link-list-item" href=${item.path}>${item.label}</a></li>`)}
        </ul>
      </section>
    `)}
    <button type="button" class="button button-secondary more-signout" onClick=${onSignOut}>Çıkış yap</button>
  `;
}

export function SoonScreen({ title }) {
  return html`
    <header class="screen-heading">
      <p class="screen-kicker">Yakında</p>
      <h1 class="screen-title" tabindex="-1">${title}</h1>
    </header>
    <section class="card">
      <p class="card-text">Bu bölüm yakında açılacak.</p>
      <p class="card-text"><a href="/panel/">Bugün ekranına dön</a></p>
    </section>
  `;
}
