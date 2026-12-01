// News for the public site come from the panel's release snapshot (.release/news.json, written by
// scripts/fetch-release.mjs from public.get_build_release()). This module has no site imports
// besides site-config.js, so vite.config.js can load it before content-pages.js computes routes.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { siteConfig } from './site-config.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Covers are copied by the panel API to media-public/news/<name>.<webp|jpg> (iOS cannot encode WebP).
export const COVER_PATH = /^news\/[a-z0-9-]+\.(?:webp|jpg)$/;
export const NEWS_CATEGORIES = ['Takımdan', 'Özel Günler', 'FRC Gelişmeleri', 'Teknik'];
export const CONFIG_NEWS_ERROR = 'Haberler panelden yönetiliyor; site-config.js news dizisini boşaltın.';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positiveInt = value => Number.isInteger(value) && value > 0;

function validateVersion(version, at, problems) {
  if (!isObject(version)) return problems.push(`${at} bir nesne olmalı`);
  if (typeof version.versionId !== 'string' || !version.versionId.trim()) problems.push(`${at}.versionId eksik`);
  for (const field of ['title', 'summary']) {
    if (typeof version[field] !== 'string' || !version[field].trim()) problems.push(`${at}.${field} eksik`);
  }
  if (typeof version.date !== 'string' || !DATE.test(version.date)) problems.push(`${at}.date YYYY-MM-DD olmalı`);
  if (!Array.isArray(version.paragraphs) || !version.paragraphs.every(item => typeof item === 'string')) problems.push(`${at}.paragraphs metin dizisi olmalı`);
  if (version.sourceUrl != null && typeof version.sourceUrl !== 'string') problems.push(`${at}.sourceUrl metin olmalı`);
  if (version.cover != null) {
    const cover = version.cover;
    if (!isObject(cover)) problems.push(`${at}.cover bir nesne olmalı`);
    else {
      if (typeof cover.publicPath !== 'string' || !COVER_PATH.test(cover.publicPath)) problems.push(`${at}.cover.publicPath geçersiz: ${JSON.stringify(cover.publicPath)}`);
      if (!positiveInt(cover.width) || !positiveInt(cover.height)) problems.push(`${at}.cover genişlik/yükseklik pozitif tamsayı olmalı`);
      if (cover.alt != null && typeof cover.alt !== 'string') problems.push(`${at}.cover.alt metin olmalı`);
    }
  }
}

// Problems with a snapshot; an empty list means it is valid.
export function validateSnapshot(json) {
  if (!isObject(json)) return ['paket bir nesne olmalı'];
  const problems = [];
  if (!Number.isInteger(json.releaseId) || json.releaseId < 0) problems.push('releaseId 0 ya da daha büyük bir tamsayı olmalı');
  if (!Array.isArray(json.articles)) return [...problems, 'articles bir dizi olmalı'];
  const slugs = new Set();
  json.articles.forEach((article, index) => {
    const at = `articles[${index}]`;
    if (!isObject(article)) return problems.push(`${at} bir nesne olmalı`);
    if (typeof article.slug !== 'string' || !SLUG.test(article.slug)) problems.push(`${at}.slug geçersiz: ${JSON.stringify(article.slug)}`);
    else if (slugs.has(article.slug)) problems.push(`${at}.slug birden fazla kez var: ${article.slug}`);
    else slugs.add(article.slug);
    if (!NEWS_CATEGORIES.includes(article.category)) problems.push(`${at}.category geçersiz: ${JSON.stringify(article.category)}`);
    if (!isObject(article.tr)) problems.push(`${at}.tr eksik`);
    else validateVersion(article.tr, `${at}.tr`, problems);
    if (article.en != null) validateVersion(article.en, `${at}.en`, problems);
  });
  return problems;
}

const coverImage = cover => cover ? `/assets/news/${cover.publicPath.slice('news/'.length)}` : '';

// Site records (the same shape site-config.js news used) from a valid snapshot. The TR version owns the
// cover, date and category; the EN text is a translation of the same article.
export function toNewsRecords(snapshot) {
  return snapshot.articles.map(({ slug, category, tr, en }) => ({
    status: 'published',
    slug,
    category,
    date: tr.date,
    title: tr.title,
    summary: tr.summary,
    paragraphs: [...tr.paragraphs],
    image: coverImage(tr.cover),
    imageAlt: tr.cover?.alt || '',
    imageWidth: tr.cover?.width ?? null,
    imageHeight: tr.cover?.height ?? null,
    url: tr.sourceUrl || '',
    versionId: tr.versionId,
    languages: en ? ['tr', 'en'] : ['tr'],
    ...(en ? { en: { title: en.title, summary: en.summary, paragraphs: [...en.paragraphs], imageAlt: en.cover?.alt || '', url: en.sourceUrl || '', versionId: en.versionId } } : {}),
  }));
}

// News have one source, the panel: hand-written site-config.js news are always refused. A production
// build (RELEASE_REQUIRED=1 or VERCEL_ENV=production) must find the release file, so a bare
// `vite build` without scripts/fetch-release.mjs cannot ship a site without news.
export function loadReleasedNews({ file = '.release/news.json', configNews = siteConfig.news, env = process.env } = {}) {
  if (Array.isArray(configNews) && configNews.length > 0) throw new Error(CONFIG_NEWS_ERROR);
  const path = isAbsolute(file) ? file : resolve(import.meta.dirname, file);
  if (!existsSync(path)) {
    if (env.RELEASE_REQUIRED === '1' || env.VERCEL_ENV === 'production') {
      throw new Error(`${path} yok: üretim derlemesi önce scripts/fetch-release.mjs çalıştırmalı (npm run build).`);
    }
    return { releaseId: 0, news: [] };
  }
  const snapshot = JSON.parse(readFileSync(path, 'utf8'));
  const problems = validateSnapshot(snapshot);
  if (problems.length) throw new Error(`${path} geçersiz:\n${problems.join('\n')}`);
  return { releaseId: snapshot.releaseId, news: toNewsRecords(snapshot) };
}
