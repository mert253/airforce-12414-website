// Privacy: nothing private leaks to an anonymous visitor, to a member outside the news desk, or
// into the static build. Accounts and the marked draft come from supabase/seed.sql (fake, local only).
import { spawn } from 'node:child_process';
import { readdir, readFile, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD, signIn } from './helpers.js';

const REPO = resolve(import.meta.dirname, '..');
const OUT_DIR = join(REPO, 'dist-privacy');
const MEMBER = { email: 'uye@example.test', password: DEV_PASSWORD };
const DRAFT_MARKER = 'DRAFT_MARKER_DO_NOT_SHIP';
const FORBIDDEN_IN_BUILD = [DRAFT_MARKER, '@example.test'];
const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

const url = () => process.env.SUPABASE_URL;
const anon = () => createClient(url(), process.env.SUPABASE_PUBLISHABLE_KEY, { auth: NO_SESSION });
const service = () => createClient(url(), process.env.SUPABASE_SECRET_KEY, { auth: NO_SESSION });
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

// "Sees nothing": either zero rows or a permission error (anon has no table grant at all).
function expectNoRows({ data, error }, table) {
  if (error) expect(error.code, `${table}: ${error.message}`).toBe('42501');
  else expect(data, table).toEqual([]);
}

async function rowCount(client, table) {
  const { count, error } = await client.from(table).select('*', { count: 'exact', head: true });
  expect(error).toBeNull();
  return count;
}

async function httpStatus(target, headers = {}) {
  const response = await fetch(target, { headers, cache: 'no-store' });
  await response.body?.cancel();
  return response.status;
}

async function filesUnder(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

function run(command) {
  return new Promise((done) => {
    const env = { ...process.env };
    delete env.RELEASE_FIXTURE;
    const log = [];
    const child = spawn(command, { cwd: REPO, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const keep = (chunk) => { log.push(String(chunk)); if (log.length > 200) log.shift(); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('close', (code) => done({ code, log: log.join('').slice(-6000) }));
  });
}

test('anon sees no panel data', async () => {
  // The tables are not empty (otherwise "0 rows" would prove nothing).
  expect(await rowCount(service(), 'articles')).toBeGreaterThan(0);
  expect(await rowCount(service(), 'members')).toBeGreaterThan(0);

  const client = anon();
  for (const table of ['articles', 'article_versions', 'members', 'media_assets']) {
    expectNoRows(await client.from(table).select('*').limit(5), table);
  }

  // A private object exists; without a signed URL nobody gets it.
  const path = `privacy-e2e/${unique()}.png`;
  const admin = service();
  const upload = await admin.storage.from('media-private')
    .upload(path, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), { contentType: 'image/png' });
  expect(upload.error).toBeNull();
  try {
    const blocked = [400, 401, 403, 404];
    const publishable = process.env.SUPABASE_PUBLISHABLE_KEY;
    expect(blocked).toContain(await httpStatus(`${url()}/storage/v1/object/public/media-private/${path}`));
    expect(blocked).toContain(await httpStatus(`${url()}/storage/v1/object/media-private/${path}`));
    expect(blocked).toContain(await httpStatus(`${url()}/storage/v1/object/media-private/${path}`, {
      apikey: publishable, authorization: `Bearer ${publishable}`,
    }));
    const listed = await client.storage.from('media-private').list('privacy-e2e');
    expect(listed.data ?? []).toEqual([]);
  } finally {
    await admin.storage.from('media-private').remove([path]);
  }
});

test('other subteam member sees no news drafts', async ({ page }) => {
  await signIn(page, MEMBER);
  const menu = page.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(menu.getByRole('link', { name: 'Bugün' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Haberler' })).toHaveCount(0);

  await page.goto('/panel/haberler/');
  await expect(page.getByRole('heading', { level: 1, name: 'Yetkiniz yok' })).toBeVisible();
  await expect(page.getByText('Deneme taslak haber')).toHaveCount(0);
  await expect(page.getByText(DRAFT_MARKER)).toHaveCount(0);

  // The same account straight against the database: nothing.
  const client = anon();
  const { error } = await client.auth.signInWithPassword(MEMBER);
  expect(error).toBeNull();
  for (const table of ['articles', 'article_versions', 'media_assets']) {
    expectNoRows(await client.from(table).select('*').limit(5), table);
  }
  await client.auth.signOut();
});

test('build output has no draft or member data', async () => {
  test.setTimeout(5 * 60_000);
  // The marked draft must exist and stay a draft, or the scan below would pass vacuously.
  const { data: marked, error } = await service().from('article_versions').select('status')
    .like('title', `%${DRAFT_MARKER}%`);
  expect(error).toBeNull();
  expect(marked.length).toBeGreaterThan(0);
  expect(marked.every((row) => row.status === 'draft')).toBe(true);

  await rm(OUT_DIR, { recursive: true, force: true });
  const build = await run('node scripts/fetch-release.mjs && npx vite build --outDir dist-privacy --emptyOutDir');
  expect(build.code, build.log).toBe(0);

  const files = await filesUnder(OUT_DIR);
  expect(files.some((file) => file.endsWith('index.html'))).toBe(true);
  const leaks = [];
  for (const file of files) {
    const text = (await readFile(file)).toString('latin1');
    for (const needle of FORBIDDEN_IN_BUILD) if (text.includes(needle)) leaks.push(`${relative(REPO, file)}: ${needle}`);
  }
  expect(leaks).toEqual([]);
});
