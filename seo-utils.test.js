import './test-clock.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRobotsTxt, generateSitemapXml, normalizeSiteUrl } from './seo-utils.js';
import { pages } from './site-pages.js';

test('normalizeSiteUrl accepts only valid HTTPS origins', () => {
  assert.equal(normalizeSiteUrl(''), '');
  assert.equal(normalizeSiteUrl('http://example.com'), '');
  assert.equal(normalizeSiteUrl('https://air-force-12414-v2.vercel.app/'), 'https://air-force-12414-v2.vercel.app');
  assert.equal(normalizeSiteUrl('not-a-url'), '');
});

test('generateRobotsTxt omits sitemap when siteUrl is empty and includes it when set', () => {
  const local = generateRobotsTxt('');
  assert.equal(local, 'User-agent: *\nAllow: /\nDisallow: /panel/\nDisallow: /api/\n');
  assert.doesNotMatch(local, /Sitemap:/);

  const live = generateRobotsTxt('https://air-force-12414-v2.vercel.app');
  assert.equal(live, 'User-agent: *\nAllow: /\nDisallow: /panel/\nDisallow: /api/\n\nSitemap: https://air-force-12414-v2.vercel.app/sitemap.xml\n');
});

test('generateSitemapXml includes only indexable pages with TR/EN hreflang alternates', () => {
  assert.equal(generateSitemapXml(pages, ''), '');

  const xml = generateSitemapXml(pages, 'https://air-force-12414-v2.vercel.app');
  assert.match(xml, /<loc>https:\/\/air-force-12414-v2\.vercel\.app\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/air-force-12414-v2\.vercel\.app\/en\/<\/loc>/);
  assert.match(xml, /hreflang="tr" href="https:\/\/air-force-12414-v2\.vercel\.app\/takim\/"/);
  assert.match(xml, /hreflang="en" href="https:\/\/air-force-12414-v2\.vercel\.app\/en\/team\/"/);
  assert.match(xml, /hreflang="x-default" href="https:\/\/air-force-12414-v2\.vercel\.app\/takim\/"/);
  assert.doesNotMatch(xml, /404\.html/);
  assert.doesNotMatch(xml, /\/kaynaklar\//);
});

test('sitemap lists the event detail page with its English alternate and leaves out the empty journal', () => {
  const xml = generateSitemapXml(pages, 'https://team12414.com');
  assert.match(xml, /<loc>https:\/\/team12414\.com\/etkinlikler\/ankara-regional\/<\/loc>/);
  assert.match(xml, /hreflang="en" href="https:\/\/team12414\.com\/en\/events\/ankara-regional\/"/);
  assert.doesNotMatch(xml, /\/gunluk\/|\/en\/journal\//);
});

test('sitemap writes alternates only for the languages a page has', () => {
  const xml = generateSitemapXml([
    { path: '/gunluk/sadece-tr/', originalPath: '/gunluk/sadece-tr/', alternateLangs: ['tr'] },
    { path: '/gunluk/iki-dilli/', originalPath: '/gunluk/iki-dilli/', alternateLangs: ['tr', 'en'] },
    { path: '/takim/', originalPath: '/takim/' },
  ], 'https://team12414.com');
  const entry = path => xml.match(new RegExp(`<url>\\s*<loc>https://team12414\\.com${path}</loc>[\\s\\S]*?</url>`))[0];
  assert.doesNotMatch(entry('/gunluk/sadece-tr/'), /hreflang="en"/);
  assert.match(entry('/gunluk/sadece-tr/'), /hreflang="tr" href="https:\/\/team12414\.com\/gunluk\/sadece-tr\/"/);
  assert.match(entry('/gunluk/sadece-tr/'), /hreflang="x-default"/);
  assert.match(entry('/gunluk/iki-dilli/'), /hreflang="en" href="https:\/\/team12414\.com\/en\/journal\/iki-dilli\/"/);
  assert.match(entry('/takim/'), /hreflang="en" href="https:\/\/team12414\.com\/en\/team\/"/);
});
