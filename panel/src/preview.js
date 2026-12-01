// /panel/preview.html — draws a news draft exactly as the public article page would, inside the
// editor's iframe. The editor sends { type: 'af-preview', lang, item } with postMessage; only
// messages from this origin are accepted. No Preact or Supabase here: only the site renderer.
import { renderContent } from '/content-pages.js';

const root = document.getElementById('preview');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

export function previewMarkup(item, lang) {
  const title = item?.title || (lang === 'en' ? 'Untitled post' : 'Başlıksız yazı');
  // renderContent escapes every field and filters every URL (safeHref / safeImageSrc).
  return `<header class="page-heading"><h1>${escapeHtml(title)}</h1></header>${renderContent('article', item, lang)}`;
}

window.addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.source !== window.parent) return;
  const { type, lang, item } = event.data || {};
  if (type !== 'af-preview' || !['tr', 'en'].includes(lang) || !item || typeof item !== 'object') return;
  document.documentElement.lang = lang;
  root.innerHTML = previewMarkup(item, lang);
});

// A preview is a picture of the page: links do not navigate away from it.
root.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('a')) event.preventDefault();
});

// Tell the editor the frame is ready, so the first draft is sent without a race.
if (window.parent !== window) window.parent.postMessage({ type: 'af-preview-ready' }, location.origin);
