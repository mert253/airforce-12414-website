// Writes the news release the static build renders: .release/news.json plus the cover images in
// public/assets/news/. Runs before `vite build` (npm run build).
//
//   RELEASE_FIXTURE=sample or --fixture=sample  copy scripts/fixtures/release.sample.json (local only)
//   SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY      read public.get_build_release() and download covers
//   neither                                      write an empty release
//
// A production build (RELEASE_REQUIRED=1, or VERCEL_ENV=production) must read the real release:
// missing variables or a fixture fail it. Any network, HTTP, validation or cover error fails every
// build, so the site is never rebuilt with a partial or stale set of news. The one exception is a
// cover answering HTTP 404: its consent was withdrawn and the public copy removed, so the cover is
// dropped from the versions that use it (with a warning) and the article is built without it.
// RELEASE_ROOT (tests) moves the output directories; the default is the repository.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { validateSnapshot } from '../release-content.js';

const fixtures = resolve(import.meta.dirname, 'fixtures');
const root = resolve(process.env.RELEASE_ROOT || resolve(import.meta.dirname, '..'));
const releaseDir = join(root, '.release');
const coverDir = join(root, 'public', 'assets', 'news');
const required = process.env.RELEASE_REQUIRED === '1' || process.env.VERCEL_ENV === 'production';
const fixture = process.argv.slice(2).find(arg => arg.startsWith('--fixture='))?.slice('--fixture='.length) || process.env.RELEASE_FIXTURE || '';
const EMPTY = { releaseId: 0, articles: [] };
const TIMEOUT = 30_000;

class ReleaseError extends Error {}
const fail = message => { throw new ReleaseError(message); };

function checked(snapshot, source) {
  const problems = validateSnapshot(snapshot);
  if (problems.length) fail(`${source} geçersiz:\n  ${problems.join('\n  ')}`);
  return snapshot;
}

const coverPaths = snapshot => [...new Set(snapshot.articles.map(article => article.tr.cover?.publicPath).filter(Boolean))];

function clearCovers() {
  mkdirSync(coverDir, { recursive: true });
  for (const name of readdirSync(coverDir)) rmSync(join(coverDir, name), { recursive: true, force: true });
}

// Written only after every cover is in place; the rename keeps a reader from seeing half a file.
function writeRelease(snapshot) {
  mkdirSync(releaseDir, { recursive: true });
  const temporary = join(releaseDir, `news.json.${process.pid}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  renameSync(temporary, join(releaseDir, 'news.json'));
}

async function request(url, init, what, { allowMissing = false } = {}) {
  let response;
  try { response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) }); }
  catch (error) { fail(`${what} okunamadı (${url}): ${error.cause?.code || error.message}`); }
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) fail(`${what} okunamadı (${url}): HTTP ${response.status}`);
  return response;
}

// Removes a cover whose public copy no longer exists from every version that uses it.
function dropCover(snapshot, path) {
  for (const article of snapshot.articles) {
    for (const version of [article.tr, article.en]) {
      if (version?.cover?.publicPath === path) version.cover = null;
    }
  }
}

async function fromFixture(name) {
  if (required) fail('üretim derlemesi örnek paket (RELEASE_FIXTURE) kullanamaz');
  if (name !== 'sample') fail(`bilinmeyen fikstür: ${name}`);
  const snapshot = checked(JSON.parse(readFileSync(join(fixtures, 'release.sample.json'), 'utf8')), 'release.sample.json');
  clearCovers();
  for (const path of coverPaths(snapshot)) copyFileSync(join(fixtures, path), join(coverDir, basename(path)));
  return snapshot;
}

async function fromSupabase(baseUrl, key) {
  const base = baseUrl.replace(/\/+$/, '');
  const response = await request(`${base}/rest/v1/rpc/get_build_release`, {
    method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: '{}',
  }, 'yayın paketi');
  let snapshot;
  try { snapshot = await response.json(); }
  catch { fail('yayın paketi JSON değil'); }
  checked(snapshot, 'yayın paketi');
  // Every cover is read before the folder changes: a failed download leaves the last good set in place.
  const covers = new Map();
  for (const path of coverPaths(snapshot)) {
    const cover = await request(`${base}/storage/v1/object/public/media-public/${path}`, {}, `kapak ${path}`, { allowMissing: true });
    if (!cover) {
      console.warn(`fetch-release: uyarı — kapak ${path} bulunamadı (HTTP 404, kaldırılmış); haber kapaksız derleniyor`);
      dropCover(snapshot, path);
      continue;
    }
    const bytes = Buffer.from(await cover.arrayBuffer());
    if (!bytes.length) fail(`kapak ${path} boş`);
    covers.set(basename(path), bytes);
  }
  clearCovers();
  for (const [name, bytes] of covers) writeFileSync(join(coverDir, name), bytes);
  return snapshot;
}

async function main() {
  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || '';
  let snapshot;
  let source;
  if (fixture) { snapshot = await fromFixture(fixture); source = `fikstür ${fixture}`; }
  else if (url && key) { snapshot = await fromSupabase(url, key); source = 'Supabase'; }
  else if (required) fail('üretim derlemesi için SUPABASE_URL ve SUPABASE_PUBLISHABLE_KEY gerekli');
  else { clearCovers(); snapshot = EMPTY; source = 'boş paket (Supabase değişkenleri yok)'; }
  writeRelease(snapshot);
  console.log(`fetch-release: .release/news.json — ${source}, releaseId ${snapshot.releaseId}, ${snapshot.articles.length} haber`);
}

main().catch(error => {
  console.error(`fetch-release: ${error instanceof ReleaseError ? error.message : error.stack || error}`);
  process.exit(1);
});
