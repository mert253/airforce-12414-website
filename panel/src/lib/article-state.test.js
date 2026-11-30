import test from 'node:test';
import assert from 'node:assert/strict';
import { missingFields, statusLabel, languageState, needsTranslation, approveBlockers, previewItem, newsErrorMessage, buildNewsRows, filterNewsRows, isBlank } from './article-state.js';

test('missingFields lists required fields and cover_alt only with a cover', () => {
  assert.deepEqual(missingFields({ title: '', summary: '', paragraphs: [' '], publish_date: null }), ['title', 'summary', 'paragraphs', 'publish_date']);
  assert.deepEqual(missingFields({ title: 'a', summary: 'b', paragraphs: ['c'], publish_date: '2026-12-20', cover_asset_id: 'x', cover_alt: '' }), ['cover_alt']);
});

test('missingFields trims whitespace like the database rule', () => {
  assert.deepEqual(missingFields({ title: '  ', summary: '\t', paragraphs: [], publish_date: '2026-12-20' }), ['title', 'summary', 'paragraphs']);
  assert.deepEqual(missingFields({ title: 'a', summary: 'b', paragraphs: ['', ' x '], publish_date: '2026-12-20', cover_asset_id: 'x', cover_alt: ' alt ' }), []);
  assert.deepEqual(missingFields({ title: 'a', summary: 'b', paragraphs: ['c'], publish_date: '2026-12-20', cover_asset_id: null, cover_alt: '' }), []);
});

test('statusLabel names every version status', () => {
  assert.equal(statusLabel('draft'), 'Taslak');
  assert.equal(statusLabel('in_review'), 'İncelemede');
  assert.equal(statusLabel('changes_requested'), 'Düzeltme istendi');
  assert.equal(statusLabel('approved'), 'Onaylandı');
  assert.equal(statusLabel('superseded'), 'Eski sürüm');
});

const version = (id, lang, status) => ({ id, lang, status });

test('languageState shows a new draft on top of a live version', () => {
  const tr = [version('t1', 'tr', 'approved'), version('t2', 'tr', 'draft')];
  const state = languageState({ tr, en: [], live: { tr: 't1', en: null } });
  assert.equal(state.tr, 'yayında, yeni taslak var');
  assert.equal(state.en, 'yok');
});

test('languageState covers draft, review, approved and live', () => {
  const live = { tr: null, en: null };
  assert.equal(languageState({ tr: [version('a', 'tr', 'draft')], en: [], live }).tr, 'taslak');
  assert.equal(languageState({ tr: [version('a', 'tr', 'changes_requested')], en: [], live }).tr, 'taslak');
  assert.equal(languageState({ tr: [version('a', 'tr', 'in_review')], en: [], live }).tr, 'incelemede');
  assert.equal(languageState({ tr: [version('a', 'tr', 'approved')], en: [], live }).tr, 'onaylı');
  assert.equal(languageState({ tr: [version('a', 'tr', 'approved')], en: [], live: { tr: 'a' } }).tr, 'yayında');
  assert.equal(languageState({ tr: [version('a', 'tr', 'superseded')], en: [], live }).tr, 'yok');
  assert.equal(languageState({ tr: [version('a', 'tr', 'approved'), version('b', 'tr', 'in_review')], en: [], live: { tr: 'a' } }).tr, 'yayında, yeni taslak var');
});

test('needsTranslation: TR approved or live and EN missing or only a draft', () => {
  assert.equal(needsTranslation({ tr: 'onaylı', en: 'yok' }), true);
  assert.equal(needsTranslation({ tr: 'yayında', en: 'taslak' }), true);
  assert.equal(needsTranslation({ tr: 'yayında, yeni taslak var', en: 'yok' }), true);
  assert.equal(needsTranslation({ tr: 'onaylı', en: 'incelemede' }), false);
  assert.equal(needsTranslation({ tr: 'taslak', en: 'yok' }), false);
});

test('approveBlockers explains why approval is not possible', () => {
  const full = { title: 'a', summary: 'b', paragraphs: ['c'], publish_date: '2026-12-20' };
  assert.deepEqual(approveBlockers(full, null), []);
  assert.match(approveBlockers({ ...full, title: '' }, null)[0], /Başlık/);
  assert.match(approveBlockers({ ...full, cover_asset_id: 'x', cover_alt: 'alt' }, { visibility: 'team' })[0], /dış yayına onaylı değil/);
  assert.deepEqual(approveBlockers({ ...full, cover_asset_id: 'x', cover_alt: 'alt' }, { visibility: 'approved_external' }), []);
});

test('previewItem has the shape of a siteConfig.news record', () => {
  const item = previewItem({ slug: 'deneme', category: 'Teknik' },
    { title: 'T', summary: 'S', publish_date: '2026-12-20', paragraphs: ['a', ' ', 'b'], source_url: 'https://example.test/x', cover_alt: 'Alt' },
    { url: 'https://example.test/c.webp', width: 1600, height: 900 });
  assert.deepEqual(item, {
    slug: 'deneme', category: 'Teknik', title: 'T', summary: 'S', date: '2026-12-20', paragraphs: ['a', 'b'],
    url: 'https://example.test/x', image: 'https://example.test/c.webp', imageAlt: 'Alt', imageWidth: 1600, imageHeight: 900,
  });
  assert.equal(previewItem({ slug: 'x', category: 'Takımdan' }, { title: '', summary: '', paragraphs: [] }, null).image, '');
});

test('newsErrorMessage maps database errors to Turkish messages', () => {
  assert.equal(newsErrorMessage({ code: '23505' }), 'Bu adres başka bir haberde kullanılıyor.');
  assert.equal(newsErrorMessage({ code: 'P0001', message: 'review_note_required' }), 'Düzeltme isterken bir not yazın.');
  assert.match(newsErrorMessage({ code: 'XX' }), /tamamlanamadı/);
});

test('buildNewsRows and filterNewsRows: status, language, author, category, missing translation', () => {
  const articles = [
    { id: 'a1', slug: 'taslak', category: 'Takımdan', created_by: 'u1', created_at: '2026-12-01T00:00:00Z' },
    { id: 'a2', slug: 'onayli', category: 'Teknik', created_by: 'u2', created_at: '2026-12-01T00:00:00Z' },
  ];
  const versions = [
    { id: 'v1', article_id: 'a1', lang: 'tr', number: 1, status: 'draft', title: 'Taslak', author_id: 'u1', updated_at: '2026-12-02T00:00:00Z' },
    { id: 'v2', article_id: 'a2', lang: 'tr', number: 1, status: 'approved', title: 'Onaylı', author_id: 'u1', updated_at: '2026-12-03T00:00:00Z' },
    { id: 'v3', article_id: 'a2', lang: 'en', number: 1, status: 'draft', title: '', author_id: 'u3', updated_at: '2026-12-01T00:00:00Z' },
  ];
  const rows = buildNewsRows(articles, versions, [{ article_id: 'a2', lang: 'tr', version_id: 'v2' }]);
  assert.deepEqual(rows.map((row) => [row.id, row.title, row.state.tr, row.state.en]), [
    ['a2', 'Onaylı', 'yayında', 'taslak'],
    ['a1', 'Taslak', 'taslak', 'yok'],
  ]);
  const ids = (filters) => filterNewsRows(rows, filters).map((row) => row.id);
  assert.deepEqual(ids({}), ['a2', 'a1']);
  assert.deepEqual(ids({ missingTranslation: true }), ['a2']);
  assert.deepEqual(ids({ status: 'live' }), ['a2']);
  assert.deepEqual(ids({ status: 'draft', lang: 'tr' }), ['a1']);
  assert.deepEqual(ids({ status: 'draft' }), ['a2', 'a1']);
  assert.deepEqual(ids({ lang: 'en' }), ['a2']);
  assert.deepEqual(ids({ author: 'u3' }), ['a2']);
  assert.deepEqual(ids({ category: 'Takımdan' }), ['a1']);
});

test('tab, newline and NBSP count as empty, the same cases as version_complete.test.sql', () => {
  const full = { title: 'Başlık', summary: 'Özet', paragraphs: ['Paragraf'], publish_date: '2026-12-20', cover_alt: '' };
  for (const blank of ['\t', '\n', ' ']) {
    assert.deepEqual(missingFields({ ...full, title: blank }), ['title']);
    assert.deepEqual(missingFields({ ...full, summary: blank }), ['summary']);
    assert.deepEqual(missingFields({ ...full, cover_asset_id: 'x', cover_alt: blank }), ['cover_alt']);
  }
  assert.deepEqual(missingFields({ ...full, paragraphs: ['\t', '\n', ' '] }), ['paragraphs']);
  assert.deepEqual(missingFields({ ...full, paragraphs: ['\n', ' metin'] }), []);
  assert.equal(isBlank(' \t\r\n 　﻿'), true);
  assert.equal(isBlank(null) && isBlank(''), true);
  assert.equal(isBlank(' a '), false);
});

test('isBlank uses exactly the whitespace set of String.prototype.trim()', () => {
  for (let code = 0; code <= 0xffff; code += 1) {
    const char = String.fromCharCode(code);
    assert.equal(isBlank(char), char.trim() === '', `U+${code.toString(16).padStart(4, '0')}`);
  }
});
