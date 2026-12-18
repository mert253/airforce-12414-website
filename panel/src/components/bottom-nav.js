// Navigation: a bottom tab bar under 900px, a left menu on wider screens (same items).
import { html } from 'htm/preact';
import { groupMore } from '../lib/nav.js';

// A tab is current on its own path; "Diğer" is also current on the screens listed under it.
export function isCurrent(item, path, moreItems = []) {
  if (!item.path) return false;
  if (item.id === 'more') return path === item.path || moreItems.some((entry) => entry.path && path.startsWith(entry.path));
  if (item.path === '/panel/') return path === '/panel/';
  return path.startsWith(item.path);
}

// Plain 24px line icons drawn with currentColor, so they follow the tab's state colour.
// They are decoration only: the visible label names each link.
const ICONS = {
  today: 'M12 3 3 10.5V21h6v-6h6v6h6V10.5z',
  tasks: 'M5 4h14v16H5zM9 9l2 2 4-4M9 16h6',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

function TabIcon({ id }) {
  return html`
    <svg class="bottom-nav-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" stroke-width=${id === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round">
      <path d=${ICONS[id] || ICONS.more} />
    </svg>
  `;
}

const current = (yes) => (yes ? 'page' : undefined);

export function BottomNav({ menu, path }) {
  return html`
    <nav class="bottom-nav" aria-label="Alt menü">
      ${menu.tabs.map((tab) => html`
        <a class="bottom-nav-link" href=${tab.path} aria-current=${current(isCurrent(tab, path, menu.more))}>
          <${TabIcon} id=${tab.id} />
          <span class="bottom-nav-label">${tab.label}</span>
        </a>
      `)}
    </nav>
  `;
}

export function SideNav({ menu, path, onSignOut }) {
  const groups = groupMore(menu.more);
  return html`
    <nav class="side-nav" aria-label="Panel menüsü">
      <ul class="side-nav-list">
        ${menu.tabs.filter((tab) => tab.id !== 'more').map((tab) => html`
          <li><a class="side-nav-link" href=${tab.path} aria-current=${current(isCurrent(tab, path))}>${tab.label}</a></li>
        `)}
      </ul>
      ${groups.map((group) => html`
        <div class="side-nav-group" role="group" aria-labelledby=${`side-${group.id}`} key=${group.id}>
          <p class="side-nav-heading" id=${`side-${group.id}`}>${group.label}</p>
          <ul class="side-nav-list">
            ${group.items.map((item) => html`
              <li><a class="side-nav-link" href=${item.path} aria-current=${current(isCurrent(item, path))}>${item.label}</a></li>
            `)}
          </ul>
        </div>
      `)}
      <button type="button" class="side-nav-signout" onClick=${onSignOut}>Çıkış yap</button>
    </nav>
  `;
}
