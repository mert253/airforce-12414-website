import { localizedPath } from './locale.js';

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[char]);
}

export function normalizeSiteUrl(siteUrl) {
  if (typeof siteUrl !== 'string' || !siteUrl.trim()) return '';
  try {
    const parsed = new URL(siteUrl.trim());
    return parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
}

export function generateRobotsTxt(siteUrl = '') {
  const origin = normalizeSiteUrl(siteUrl);
  const lines = ['User-agent: *', 'Allow: /', 'Disallow: /panel/', 'Disallow: /api/'];
  if (origin) lines.push('', `Sitemap: ${origin}/sitemap.xml`);
  return `${lines.join('\n')}\n`;
}

export function generateSitemapXml(pages = [], siteUrl = '') {
  const origin = normalizeSiteUrl(siteUrl);
  if (!origin) return '';
  const indexable = pages.filter(page => page && !page.hidden && !page.noindex);
  const urls = indexable.map(page => {
    const originalPath = page.originalPath || page.path;
    const loc = new URL(page.path, origin).href;
    // Only the languages the page exists in: a news article may be Turkish only.
    const languages = Array.isArray(page.alternateLangs) ? page.alternateLangs : ['tr', 'en'];
    const href = lang => new URL(localizedPath(originalPath, lang), origin).href;
    return [
      '  <url>',
      `    <loc>${escapeXml(loc)}</loc>`,
      ...['tr', 'en'].filter(lang => languages.includes(lang))
        .map(lang => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(href(lang))}"/>`),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(href('tr'))}"/>`,
      '  </url>',
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}
