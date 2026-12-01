// Encrypted backup of the panel: database dump (schema + data, plus the auth schema's data so the
// accounts members point at can be restored) and every object in the private media bucket, packed
// into one tar and encrypted with age for the mentor's public key. auth.sql holds password hashes:
// the age private key is as sensitive as the database itself.
//
//   npm run backup   →   .backup/af12414-<YYYY-MM-DD>.tar.age
//
// Server/admin only. Needs, from the environment (never commit them):
//   SUPABASE_DB_URL        Postgres connection string of the project (secret)
//   SUPABASE_URL           project URL
//   SUPABASE_SECRET_KEY    secret key, reads the private bucket (secret)
//   BACKUP_AGE_RECIPIENT   mentor's age public key (age1...)
// and the tools `supabase` (CLI; `supabase db dump` runs pg_dump in Docker), `tar`, `age`.
// The unencrypted work directory is always deleted, also after an error. Secrets are never printed.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = resolve(import.meta.dirname, '..');
export const REQUIRED_VARIABLES = ['SUPABASE_DB_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'BACKUP_AGE_RECIPIENT'];
export const REQUIRED_TOOLS = ['supabase', 'tar', 'age'];
export const BUCKET = 'media-private';
const LOCAL_CLI = join(REPO, 'node_modules', 'supabase', 'dist', 'supabase.js');

class BackupError extends Error {}

export function backupFileName(date = new Date()) {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
  return `af12414-${day}.tar.age`;
}

export function missingVariables(env) {
  return REQUIRED_VARIABLES.filter((name) => !String(env[name] ?? '').trim());
}

export async function missingTools(tools, which) {
  const missing = [];
  for (const tool of tools) {
    let found = false;
    try { found = Boolean(await which(tool)); } catch { found = false; }
    if (!found) missing.push(tool);
  }
  return missing;
}

export function dumpCommands({ dbUrl, dir }) {
  const base = ['db', 'dump', '--db-url', dbUrl];
  return [
    { command: 'supabase', args: [...base, '--schema', 'public,app', '-f', `${dir}/schema.sql`] },
    { command: 'supabase', args: [...base, '--data-only', '-f', `${dir}/data.sql`] },
    // auth.users and auth.identities (with password hashes): public.members references them.
    { command: 'supabase', args: [...base, '--data-only', '--schema', 'auth', '-f', `${dir}/auth.sql`] },
  ];
}

export const tarArgs = (archive, folder) => ['-czf', archive, folder];
export const ageArgs = (recipient, input, output) => ['-r', recipient, '-o', output, input];

// Storage lists one folder at a time; entries without an id are folders.
export async function walkObjects(list, { pageSize = 100 } = {}) {
  const files = [];
  const folders = [''];
  while (folders.length) {
    const prefix = folders.shift();
    for (let offset = 0; ; offset += pageSize) {
      const page = await list(prefix, { limit: pageSize, offset });
      for (const entry of page) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id == null) folders.push(path);
        else files.push(path);
      }
      if (page.length < pageSize) break;
    }
  }
  return files;
}

export function redact(text, secrets) {
  let out = String(text);
  for (const secret of secrets) if (secret) out = out.split(secret).join('[gizli]');
  return out;
}

function defaultWhich(name) {
  if (name === 'supabase' && existsSync(LOCAL_CLI)) return LOCAL_CLI;
  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { stdio: 'ignore' });
  return result.status === 0;
}

// The CLI from node_modules runs through node, so no shell is needed (the db URL stays one argument).
function launcher(command) {
  if (command === 'supabase' && existsSync(LOCAL_CLI)) return { file: process.execPath, prefix: [LOCAL_CLI] };
  return { file: command, prefix: [] };
}

function run(command, args, { cwd, secrets, label }) {
  const { file, prefix } = launcher(command);
  return new Promise((done, fail) => {
    const stderr = [];
    const child = spawn(file, [...prefix, ...args], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.on('data', (chunk) => { stderr.push(String(chunk)); if (stderr.length > 100) stderr.shift(); });
    child.on('error', (error) => fail(new BackupError(`${label} başlatılamadı: ${redact(error.message, secrets)}`)));
    child.on('close', (code) => {
      if (code === 0) return done();
      fail(new BackupError(`${label} başarısız (çıkış ${code}):\n${redact(stderr.join('').slice(-4000), secrets)}`));
    });
  });
}

async function downloadPrivateMedia({ url, secretKey, dir, secrets }) {
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const bucket = client.storage.from(BUCKET);
  const paths = await walkObjects(async (prefix, { limit, offset }) => {
    const { data, error } = await bucket.list(prefix, { limit, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new BackupError(`${BUCKET} listelenemedi (${prefix || '/'}): ${redact(error.message, secrets)}`);
    return data;
  });
  for (const path of paths) {
    const { data, error } = await bucket.download(path);
    if (error) throw new BackupError(`${BUCKET}/${path} indirilemedi: ${redact(error.message, secrets)}`);
    const target = join(dir, BUCKET, ...path.split('/'));
    if (!target.startsWith(join(dir, BUCKET))) throw new BackupError(`Geçersiz dosya yolu: ${path}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await data.arrayBuffer()));
  }
  return paths;
}

export async function backup({ env = process.env, which = defaultWhich, now = new Date(), log = console.log } = {}) {
  const missingVars = missingVariables(env);
  if (missingVars.length) throw new BackupError(`Eksik ortam değişkeni: ${missingVars.join(', ')}`);
  const missing = await missingTools(REQUIRED_TOOLS, which);
  if (missing.length) throw new BackupError(`Eksik araç: ${missing.join(', ')}. Kurulum: docs/panel/isletim.md → Yedek.`);

  const secrets = [env.SUPABASE_DB_URL, env.SUPABASE_SECRET_KEY];
  const outDir = join(REPO, '.backup');
  const output = join(outDir, backupFileName(now));
  const work = await mkdtemp(join(tmpdir(), 'af12414-backup-'));
  const dataDir = join(work, 'data');
  try {
    await mkdir(dataDir, { recursive: true });
    log('Veritabanı dökümü alınıyor…');
    for (const { command, args } of dumpCommands({ dbUrl: env.SUPABASE_DB_URL, dir: dataDir })) {
      await run(command, args, { cwd: work, secrets, label: 'supabase db dump' });
    }
    log(`${BUCKET} dosyaları indiriliyor…`);
    const paths = await downloadPrivateMedia({ url: env.SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY, dir: dataDir, secrets });
    await writeFile(join(dataDir, 'manifest.json'), JSON.stringify({
      createdAt: now.toISOString(), bucket: BUCKET, objects: paths,
    }, null, 2));
    log('Paketleniyor ve şifreleniyor…');
    await run('tar', tarArgs('backup.tar.gz', 'data'), { cwd: work, secrets, label: 'tar' });
    await mkdir(outDir, { recursive: true });
    try {
      await run('age', ageArgs(env.BACKUP_AGE_RECIPIENT, join(work, 'backup.tar.gz'), output), { cwd: work, secrets, label: 'age' });
    } catch (error) {
      await rm(output, { force: true });
      throw error;
    }
    log(`Yedek hazır: .backup/${backupFileName(now)} (${paths.length} özel dosya). Okulun Google Drive klasörüne yükleyin.`);
    return output;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  backup().catch((error) => {
    const known = error instanceof BackupError;
    console.error(`Yedek alınamadı: ${known ? error.message : redact(error?.message, [process.env.SUPABASE_DB_URL, process.env.SUPABASE_SECRET_KEY])}`);
    process.exit(1);
  });
}
