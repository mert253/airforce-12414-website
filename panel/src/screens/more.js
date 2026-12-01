// /panel/diger/ — the role items, and "Yakında" for screens later plans add.
import { html } from 'htm/preact';

export function MoreScreen({ menu, onSignOut }) {
  const links = menu.more.filter((item) => item.path);
  return html`
    <header class="screen-heading">
      <h1 class="screen-title" tabindex="-1">Diğer</h1>
    </header>
    ${links.length > 0 && html`
      <ul class="link-list">
        ${links.map((item) => html`<li><a class="link-list-item" href=${item.path}>${item.label}</a></li>`)}
      </ul>
    `}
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
