import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { validateSnapshot, toNewsRecords, loadReleasedNews } from './release-content.js';

const sample = () => JSON.parse(readFileSync(resolve(import.meta.dirname, 'scripts/fixtures/release.sample.json'), 'utf8'));

test('the sample fixture is a valid snapshot', () => {
  assert.deepEqual(validateSnapshot(sample()), []);
  assert.deepEqual(validateSnapshot({ releaseId: 0, articles: [] }), []);
});

test('toNewsRecords maps tr and en with cover', () => {
  const records = toNewsRecords(sample());
  assert.equal(records.length, 3);
  const both = records.find(item => item.slug === 'iki-dilli');
  assert.equal(both.status, 'published');
  assert.equal(both.category, 'Takımdan');
  assert.equal(both.date, '2026-11-27');
  assert.equal(both.title, 'Örnek haber: iki dilli yazı');
  assert.deepEqual(both.paragraphs, ['Örnek paragraf bir.', 'Örnek paragraf iki.']);
  assert.equal(both.image, '/assets/news/iki-dilli-1a2b3c4d.webp');
  assert.equal(both.imageAlt, 'Örnek kapak görseli');
  assert.equal(both.imageWidth, 1600);
  assert.equal(both.imageHeight, 1000);
  assert.equal(both.url, '');
  assert.equal(both.versionId, 'v-tr-1');
  assert.deepEqual(both.languages, ['tr', 'en']);
  assert.deepEqual(both.en, { title: 'Sample news: a bilingual post', summary: 'This local test post is published in Turkish and English.', paragraphs: ['Sample paragraph one.', 'Sample paragraph two.'], imageAlt: 'Sample cover image', url: '', versionId: 'v-en-1' });

  const trOnly = records.find(item => item.slug === 'sadece-tr');
  assert.deepEqual(trOnly.languages, ['tr']);
  assert.equal(trOnly.en, undefined);
  assert.equal(trOnly.url, 'https://www.firstinspires.org/');

  const noCover = records.find(item => item.slug === 'teknik-not');
  assert.equal(noCover.image, '');
  assert.equal(noCover.imageAlt, '');
});

test('validateSnapshot rejects bad slug, missing tr and foreign cover path', () => {
  const bad = sample();
  bad.articles[0].slug = '../disari';
  delete bad.articles[1].tr;
  bad.articles[2].tr.cover = { publicPath: 'https://evil.test/x.webp', width: 10, height: 10, alt: 'x' };
  const problems = validateSnapshot(bad).join('\n');
  assert.match(problems, /articles\[0\]\.slug/);
  assert.match(problems, /articles\[1\]\.tr/);
  assert.match(problems, /articles\[2\]\.tr\.cover\.publicPath/);

  for (const publicPath of ['news/../x.webp', 'news/X.webp', 'news/x.png', 'media/x.webp', 'news/sub/x.jpg']) {
    const snapshot = sample();
    snapshot.articles[0].tr.cover.publicPath = publicPath;
    assert.notDeepEqual(validateSnapshot(snapshot), [], publicPath);
  }
  const jpeg = sample();
  jpeg.articles[0].tr.cover.publicPath = 'news/iphone-photo-9f8e7d6c.jpg';
  assert.deepEqual(validateSnapshot(jpeg), [], 'JPEG covers are allowed');

  const shapes = [
    null, [], { articles: [] }, { releaseId: -1, articles: [] }, { releaseId: 1.5, articles: [] }, { releaseId: '3', articles: [] }, { releaseId: 1 },
  ];
  for (const shape of shapes) assert.notDeepEqual(validateSnapshot(shape), [], JSON.stringify(shape));

  const fields = sample();
  fields.articles[0].category = 'Bilinmeyen';
  fields.articles[0].en = 'yes';
  fields.articles[1].tr.date = '27.11.2026';
  fields.articles[1].tr.paragraphs = 'tek metin';
  delete fields.articles[2].tr.versionId;
  delete fields.articles[2].en.title;
  const messages = validateSnapshot(fields).join('\n');
  for (const field of ['articles[0].category', 'articles[0].en', 'articles[1].tr.date', 'articles[1].tr.paragraphs', 'articles[2].tr.versionId', 'articles[2].en.title']) {
    assert.ok(messages.includes(field), field);
  }

  const duplicate = sample();
  duplicate.articles[1].slug = 'iki-dilli';
  assert.match(validateSnapshot(duplicate).join('\n'), /iki-dilli/);
});

test('loadReleasedNews reads the release file and returns an empty release without one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(loadReleasedNews({ file: join(dir, 'missing.json'), configNews: [] }), { releaseId: 0, news: [] });
  const file = join(dir, 'news.json');
  writeFileSync(file, JSON.stringify(sample()));
  const released = loadReleasedNews({ file, configNews: [] });
  assert.equal(released.releaseId, 7);
  assert.deepEqual(released.news.map(item => item.slug), ['iki-dilli', 'sadece-tr', 'teknik-not']);
  writeFileSync(file, JSON.stringify({ releaseId: 3, articles: [{ slug: 'Kötü' }] }));
  assert.throws(() => loadReleasedNews({ file, configNews: [] }), /articles\[0\]\.slug/);
});

test('loadReleasedNews refuses when site-config news is also filled', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'news.json');
  writeFileSync(file, JSON.stringify(sample()));
  const configNews = [{ status: 'published', slug: 'elle-yazi', title: 'Elle yazılmış' }];
  assert.throws(() => loadReleasedNews({ file, configNews }), { message: 'Haberler panelden yönetiliyor; site-config.js news dizisini boşaltın.' });
  // News have a single source: hand-written records are refused even with an empty or missing release.
  writeFileSync(file, JSON.stringify({ releaseId: 0, articles: [] }));
  assert.throws(() => loadReleasedNews({ file, configNews }), { message: 'Haberler panelden yönetiliyor; site-config.js news dizisini boşaltın.' });
  assert.throws(() => loadReleasedNews({ file: join(dir, 'missing.json'), configNews }), { message: 'Haberler panelden yönetiliyor; site-config.js news dizisini boşaltın.' });
});

test('loadReleasedNews requires the release file in a production build', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const missing = join(dir, 'missing.json');
  assert.throws(() => loadReleasedNews({ file: missing, configNews: [], env: { RELEASE_REQUIRED: '1' } }), /news\.json|fetch-release/);
  assert.throws(() => loadReleasedNews({ file: missing, configNews: [], env: { VERCEL_ENV: 'production' } }), /news\.json|fetch-release/);
  assert.deepEqual(loadReleasedNews({ file: missing, configNews: [], env: { VERCEL_ENV: 'preview' } }), { releaseId: 0, news: [] });
  assert.deepEqual(loadReleasedNews({ file: missing, configNews: [], env: {} }), { releaseId: 0, news: [] });
});
