import test from 'node:test';
import assert from 'node:assert/strict';
import {
  missingFields, statusLabel, languageState, needsTranslation, approveBlockers, previewItem, newsErrorMessage, buildNewsRows,
  filterNewsRows, isBlank, publishButtonState, withdrawConfirmText, publishControls, requestStatusLabel, pendingReviewCount,
  deskQueues,
} from './article-state.js';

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
  assert.equal(newsErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "articles_slug_key"',
    details: 'Key (slug)=(deneme) already exists.' }), 'Bu adres başka bir haberde kullanılıyor.');
  // Another unique constraint (e.g. a second open version) is not a taken slug.
  assert.match(newsErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "article_versions_one_open_idx"' }),
    /tamamlanamadı/);
  assert.match(newsErrorMessage({ code: '23505' }), /tamamlanamadı/);
  assert.equal(newsErrorMessage({ code: 'P0001', message: 'review_note_required' }), 'Düzeltme isterken bir not yazın.');
  assert.equal(newsErrorMessage({ code: 'P0001', message: 'review_note_locked' }), 'Düzeltme notu değiştirilemez.');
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

test('publishButtonState: the four request states, verbatim', () => {
  assert.deepEqual(publishButtonState(null), { label: 'Yayımla', disabled: false });
  assert.deepEqual(publishButtonState({ status: 'queued', error: null, liveUrl: null }), { label: 'Yayımlanıyor…', disabled: true });
  assert.deepEqual(publishButtonState({ status: 'building', error: null, liveUrl: null }), { label: 'Yayımlanıyor…', disabled: true });
  assert.deepEqual(publishButtonState({ status: 'live', error: null, liveUrl: 'https://team12414.com/gunluk/deneme/' }),
    { label: 'Yayında · Haberi aç', disabled: false, href: 'https://team12414.com/gunluk/deneme/' });
  assert.deepEqual(publishButtonState({ status: 'failed', error: 'deploy_hook_failed', liveUrl: null }),
    { label: 'Yayınlanamadı · Tekrar dene', disabled: false });
});

test('withdrawConfirmText: TR takes both pages down, EN only the English one', () => {
  assert.equal(withdrawConfirmText('tr'), 'Türkçe ve İngilizce sayfa birlikte kalkar.');
  assert.equal(withdrawConfirmText('en'), 'Yalnız İngilizce sayfa kalkar.');
});

const approvedVersion = (id, number, lang = 'tr') => ({ id, lang, number, status: 'approved' });

test('publishControls: an approved version can be published; EN waits for TR', () => {
  const tr = [approvedVersion('t1', 1)];
  assert.deepEqual(publishControls({ lang: 'tr', versions: tr, live: {}, request: null }).publish, { label: 'Yayımla', disabled: false });
  const en = publishControls({ lang: 'en', versions: [approvedVersion('e1', 1, 'en')], live: {}, request: null });
  assert.deepEqual(en.publish, { label: 'Yayımla', disabled: true, hint: 'Önce Türkçe sürüm yayımlanmalı.' });
  assert.equal(publishControls({ lang: 'en', versions: [approvedVersion('e1', 1, 'en')], live: { tr: 't1' }, request: null }).publish.disabled, false);
  assert.equal(publishControls({ lang: 'tr', versions: [{ id: 'd', number: 1, status: 'draft' }], live: {}, request: null }).publish, null);
});

test('publishControls follows the request of the newest approved version', () => {
  const tr = [approvedVersion('t2', 2), approvedVersion('t1', 1)];
  const request = (status, extra = {}) => ({ id: 7, kind: 'publish', lang: 'tr', version_id: 't2', status, ...extra });
  assert.equal(publishControls({ lang: 'tr', versions: tr, live: { tr: 't2' }, request: request('building') }).publish.label, 'Yayımlanıyor…');
  const live = publishControls({ lang: 'tr', versions: tr, live: { tr: 't2' }, request: request('live', { liveUrl: 'http://x/gunluk/a/' }) });
  assert.deepEqual(live.publish, { label: 'Yayında · Haberi aç', disabled: false, href: 'http://x/gunluk/a/' });
  assert.deepEqual(live.withdraw, { label: 'Yayından kaldır', disabled: false });
  const failed = publishControls({ lang: 'tr', versions: tr, live: { tr: 't1' }, request: request('failed', { message: 'Derleme başlatılamadı.' }) });
  assert.equal(failed.publish.label, 'Yayınlanamadı · Tekrar dene');
  assert.equal(failed.message, 'Derleme başlatılamadı.');
  // A request for an older version does not describe the newest approved one.
  const older = publishControls({ lang: 'tr', versions: tr, live: { tr: 't1' }, request: { ...request('live'), version_id: 't1' } });
  assert.deepEqual(older.publish, { label: 'Yayımla', disabled: false });
  // Withdrawn since: publishable again.
  assert.deepEqual(publishControls({ lang: 'tr', versions: tr, live: {}, request: request('live') }).publish, { label: 'Yayımla', disabled: false });
  // Live without a known request (e.g. seed data): nothing to publish.
  assert.equal(publishControls({ lang: 'tr', versions: tr, live: { tr: 't2' }, request: null }).publish, null);
});

test('publishControls: a withdraw in flight blocks both buttons, then reports the result', () => {
  const tr = [approvedVersion('t1', 1)];
  const withdraw = (status, extra = {}) => ({ id: 9, kind: 'withdraw', lang: 'tr', version_id: null, status, ...extra });
  const pending = publishControls({ lang: 'tr', versions: tr, live: {}, request: withdraw('building') });
  assert.deepEqual(pending.publish, { label: 'Yayımla', disabled: true });
  assert.deepEqual(pending.withdraw, { label: 'Yayından kaldırılıyor…', disabled: true });
  const done = publishControls({ lang: 'tr', versions: tr, live: {}, request: withdraw('live') });
  assert.equal(done.withdraw, null);
  assert.equal(done.note, 'Yayından kaldırıldı.');
  const failed = publishControls({ lang: 'tr', versions: tr, live: { tr: 't1' }, request: withdraw('failed', { message: 'Derleme başlatılamadı.' }) });
  assert.deepEqual(failed.withdraw, { label: 'Yayından kaldır', disabled: false });
  assert.equal(failed.message, 'Derleme başlatılamadı.');
  assert.equal(publishControls({ lang: 'tr', versions: tr, live: {}, request: null }).withdraw, null);
});

test('requestStatusLabel names each request state', () => {
  assert.equal(requestStatusLabel('publish', 'queued'), 'Sırada');
  assert.equal(requestStatusLabel('publish', 'building'), 'Derleniyor');
  assert.equal(requestStatusLabel('publish', 'live'), 'Yayında');
  assert.equal(requestStatusLabel('withdraw', 'live'), 'Kaldırıldı');
  assert.equal(requestStatusLabel('withdraw', 'failed'), 'Başarısız');
});

test('pendingReviewCount counts articles with a version in review', () => {
  assert.equal(pendingReviewCount([]), 0);
  assert.equal(pendingReviewCount([
    { article_id: 'a', status: 'in_review' }, { article_id: 'a', status: 'in_review' },
    { article_id: 'b', status: 'in_review' }, { article_id: 'c', status: 'draft' },
  ]), 2);
});

test('deskQueues: review queue, missing checks and recent requests', () => {
  const articles = [{ id: 'a1', slug: 'bir' }, { id: 'a2', slug: 'iki' }, { id: 'a3', slug: 'uc' }];
  const v = (id, articleId, lang, status, extra = {}) => ({
    id, article_id: articleId, lang, number: 1, status, title: `${id} başlık`, author_id: 'u1',
    updated_at: '2026-12-01T10:00:00Z', cover_asset_id: null, cover_alt: '', ...extra,
  });
  const versions = [
    v('r1', 'a1', 'tr', 'in_review', { updated_at: '2026-12-02T10:00:00Z' }),
    v('l2', 'a2', 'tr', 'approved', { cover_asset_id: 'm1', cover_alt: 'Alt' }),
    v('l3', 'a3', 'tr', 'approved', { cover_asset_id: 'm2', cover_alt: ' ' }),
    v('e3', 'a3', 'en', 'approved'),
  ];
  const live = [
    { article_id: 'a2', lang: 'tr', version_id: 'l2' },
    { article_id: 'a3', lang: 'tr', version_id: 'l3' },
    { article_id: 'a3', lang: 'en', version_id: 'e3' },
  ];
  const covers = { m1: 'team', m2: 'approved_external' };
  const requests = [
    { id: 5, kind: 'withdraw', lang: 'en', status: 'building', article_id: 'a3', error: null, created_at: '2026-12-03T10:00:00Z' },
    { id: 4, kind: 'publish', lang: 'tr', status: 'live', article_id: 'a2', error: null, created_at: '2026-12-02T10:00:00Z' },
  ];
  const queues = deskQueues({ articles, versions, live, covers, requests });

  assert.deepEqual(queues.review.map((row) => [row.articleId, row.lang, row.title]), [['a1', 'tr', 'r1 başlık']]);
  assert.deepEqual(queues.checks.map((row) => [row.articleId, row.problems]), [
    ['a2', ['TR yayında, EN yok.', 'TR kapak fotoğrafı dış yayına onaylı değil.']],
    ['a3', ['TR kapak alternatif metni eksik.']],
  ]);
  assert.deepEqual(queues.checks[0].live, { tr: true, en: false });
  assert.deepEqual(queues.recent.map((row) => [row.id, row.title, row.statusLabel]), [[5, 'l3 başlık', 'Derleniyor'], [4, 'l2 başlık', 'Yayında']]);
});

test('deskQueues leaves the covers of unfinished drafts out of the missing checks', () => {
  const articles = [{ id: 'a1', slug: 'bir' }];
  const draft = { id: 'd', article_id: 'a1', lang: 'tr', number: 2, status: 'draft', title: 'T', author_id: 'u', updated_at: '2026-12-01T10:00:00Z', cover_asset_id: 'm', cover_alt: '' };
  assert.deepEqual(deskQueues({ articles, versions: [draft], live: [], covers: { m: 'team' } }).checks, []);
  const live = { ...draft, id: 'l', number: 1, status: 'approved' };
  const checks = deskQueues({ articles, versions: [draft, live], live: [{ article_id: 'a1', lang: 'tr', version_id: 'l' }], covers: { m: 'team' } }).checks;
  assert.ok(checks[0].problems.includes('TR kapak fotoğrafı dış yayına onaylı değil.'));
});
