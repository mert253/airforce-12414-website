// Navigation: a bottom tab bar under 900px, a left menu on wider screens (same items).
import { html } from 'htm/preact';

// A tab is current on its own path; "Diğer" is also current on the screens listed under it.
export function isCurrent(item, path, moreItems = []) {
  if (!item.path) return false;
  if (item.id === 'more') return path === item.path || moreItems.some((entry) => entry.path && path.startsWith(entry.path));
  if (item.path === '/panel/') return path === '/panel/';
  return path.startsWith(item.path);
}

const current = (yes) => (yes ? 'page' : undefined);

export function BottomNav({ menu, path }) {
  return html`
    <nav class="bottom-nav" aria-label="Alt menü">
      ${menu.tabs.map((tab) => html`
        <a class="bottom-nav-link" href=${tab.path} aria-current=${current(isCurrent(tab, path, menu.more))}>${tab.label}</a>
      `)}
    </nav>
  `;
}

export function SideNav({ menu, path, onSignOut }) {
  const links = menu.more.filter((item) => item.path);
  return html`
    <nav class="side-nav" aria-label="Panel menüsü">
      <ul class="side-nav-list">
        ${menu.tabs.filter((tab) => tab.id !== 'more').map((tab) => html`
          <li><a class="side-nav-link" href=${tab.path} aria-current=${current(isCurrent(tab, path))}>${tab.label}</a></li>
        `)}
      </ul>
      ${links.length > 0 && html`
        <ul class="side-nav-list side-nav-group">
          ${links.map((item) => html`
            <li><a class="side-nav-link" href=${item.path} aria-current=${current(isCurrent(item, path))}>${item.label}</a></li>
          `)}
        </ul>
      `}
      <button type="button" class="side-nav-signout" onClick=${onSignOut}>Çıkış yap</button>
    </nav>
  `;
}
