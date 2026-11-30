// Shared steps for the panel e2e tests. Accounts come from supabase/seed.sql (fake, local only).
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { expect } from '@playwright/test';

const REPO = resolve(import.meta.dirname, '..');

// The "live site" of the publish tests: dist-live/ (written by fakeDeployHook) served on 4174
// the way a static host would: no caching, index.html for directory paths, a real 404 for
// anything missing. The panel API on 4173 verifies releases against it (PUBLIC_SITE_URL).
export const LIVE_SITE_PORT = 4174;
export const LIVE_SITE_URL = `http://127.0.0.1:${LIVE_SITE_PORT}`;
export const DEPLOY_HOOK_PORT = 4175;
const LIVE_DIR = join(REPO, 'dist-live');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

function listen(server, port) {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => { server.off('error', fail); done(server); });
  });
}

const close = (server) => new Promise((done) => (server?.listening ? server.close(() => done()) : done()));

async function liveFile(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  const file = resolve(LIVE_DIR, `.${decoded}`);
  if (file !== LIVE_DIR && !file.startsWith(LIVE_DIR + sep)) return null;
  try {
    const info = await stat(file);
    if (info.isFile()) return file;
    if (info.isDirectory()) {
      const index = join(file, 'index.html');
      return (await stat(index)).isFile() ? index : null;
    }
  } catch { /* missing */ }
  return null;
}

export async function startLiveSite() {
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const file = await liveFile(new URL(request.url, LIVE_SITE_URL).pathname);
    if (!file) {
      response.statusCode = 404;
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return response.end('not found');
    }
    response.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).on('error', () => response.destroy()).pipe(response);
  });
  await listen(server, LIVE_SITE_PORT);
  return { url: LIVE_SITE_URL, close: () => close(server) };
}

// Stand-in for the hosting build hook (DEPLOY_HOOK_URL): answers a POST at once and builds the
// site from the release in the local Supabase (fetch-release without RELEASE_FIXTURE) into
// dist-live/. A POST that arrives during a build queues exactly one more build, like a host
// that coalesces hook calls. stop()/start() make the hook unreachable and reachable again.
export function fakeDeployHook() {
  const state = { server: null, building: null, again: false, builds: 0, calls: 0 };
  const env = { ...process.env };
  delete env.RELEASE_FIXTURE;

  function runBuild() {
    return new Promise((done) => {
      const log = [];
      const child = spawn('node scripts/fetch-release.mjs && npx vite build --outDir dist-live --emptyOutDir', {
        cwd: REPO, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const keep = (chunk) => { log.push(String(chunk)); if (log.length > 200) log.shift(); };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.on('close', (code) => {
        state.builds += 1;
        if (code !== 0) console.error(`[fake deploy hook] build failed (exit ${code}):\n${log.join('').slice(-6000)}`);
        done(code);
      });
    });
  }

  async function build() {
    if (state.building) { state.again = true; return; }
    state.building = (async () => {
      do {
        state.again = false;
        await runBuild();
      } while (state.again);
    })();
    try { await state.building; } finally { state.building = null; }
  }

  async function start() {
    const server = createServer((request, response) => {
      request.resume();
      if (request.method !== 'POST') { response.statusCode = 405; return response.end(); }
      state.calls += 1;
      response.statusCode = 200;
      response.end('{"job":{"state":"PENDING"}}');
      build();
    });
    state.server = await listen(server, DEPLOY_HOOK_PORT);
  }

  return {
    start,
    stop: async () => { await close(state.server); state.server = null; },
    // Waits for a running build to finish (so the test does not end mid-build).
    idle: async () => { while (state.building) await state.building.catch(() => {}); },
    get calls() { return state.calls; },
    get builds() { return state.builds; },
  };
}

export const DEV_PASSWORD = 'panel-dev-sifre';
export const ADMIN = { email: 'admin@example.test', password: DEV_PASSWORD };
export const NEW_PASSWORD = 'yeni-uye-sifresi-1';

export function uniqueEmail(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
}

export async function signIn(page, { email, password }) {
  await page.goto('/panel/giris/');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bugün' })).toBeVisible();
}

// Admin opens Üyeler and creates an invitation; returns the one-time link.
export async function createInvite(page, { email, displayName, subteams = [], grants = [] }) {
  await page.goto('/panel/uyeler/');
  await expect(page.getByRole('heading', { level: 1, name: 'Üyeler' })).toBeVisible();
  const form = page.getByRole('form', { name: 'Davet aç' });
  await form.getByLabel('E-posta').fill(email);
  await form.getByLabel('Ad soyad').fill(displayName);
  for (const name of subteams) await form.getByLabel(name, { exact: true }).check();
  for (const name of grants) await form.getByLabel(name, { exact: true }).check();
  await form.getByRole('button', { name: 'Davet bağlantısı oluştur' }).click();
  const link = page.getByLabel('Davet bağlantısı');
  await expect(link).toHaveValue(/\/panel\/davet\/\?t=/);
  await expect(page.getByText('Bu bağlantı yalnız şimdi görünür.')).toBeVisible();
  return link.inputValue();
}

// The invitee opens the link in their own browser, sets a password and lands on Bugün.
// The link is built on PUBLIC_SITE_URL (one origin in production); here that is the separate
// live-site server, so the link is opened on the panel server with the same path and token.
export async function acceptInvite(page, link, { email, password = NEW_PASSWORD }) {
  const { pathname, search } = new URL(link);
  await page.goto(`${pathname}${search}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Daveti kabul et' })).toBeVisible();
  await expect(page).toHaveURL(/\/panel\/davet\/$/); // the token is removed from the address at once
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByLabel('Şifre (tekrar)').fill(password);
  await page.getByRole('button', { name: 'Daveti kabul et' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bugün' })).toBeVisible();
}

export async function noHorizontalOverflow(page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
}
