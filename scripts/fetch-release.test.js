// fetch-release.mjs runs as a child process against a fake Supabase on 127.0.0.1.
// RELEASE_ROOT points the script at a temporary directory instead of the repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const script = resolve(import.meta.dirname, 'fetch-release.mjs');
const sample = () => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/release.sample.json'), 'utf8'));
const webp = readFileSync(resolve(import.meta.dirname, 'fixtures/news/iki-dilli-1a2b3c4d.webp'));

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'fetch-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // A cover left over from an earlier build must not survive the next one.
  mkdirSync(join(root, 'public/assets/news'), { recursive: true });
  writeFileSync(join(root, 'public/assets/news/eski-00000000.webp'), webp);
  return root;
}

function run(root, env = {}, args = []) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'VERCEL_ENV', 'RELEASE_REQUIRED', 'RELEASE_FIXTURE'].includes(key)));
  return new Promise(done => {
    execFile(process.execPath, [script, ...args], { env: { ...base, RELEASE_ROOT: root, ...env }, timeout: 30_000 }, (error, stdout, stderr) =>
      done({ code: error ? error.code : 0, stdout, stderr }));
  });
}

async function fakeSupabase(t, handler) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => { requests.push({ method: request.method, url: request.url, headers: request.headers, body }); handler(request, response); });
  });
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  t.after(() => new Promise(closed => server.close(closed)));
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
}

async function closedPort() {
  const server = createServer();
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  const { port } = server.address();
  await new Promise(closed => server.close(closed));
  return `http://127.0.0.1:${port}`;
}

const json = (response, status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
const releaseFile = root => join(root, '.release/news.json');
const covers = root => readdirSync(join(root, 'public/assets/news')).sort();

test('fails production build when snapshot cannot be read', async (t) => {
  const root = workspace(t);
  const result = await run(root, { VERCEL_ENV: 'production', SUPABASE_URL: await closedPort(), SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  assert.equal(result.code, 1, result.stderr);
  assert.equal(existsSync(releaseFile(root)), false);
});

test('fails a required build without supabase env, by RELEASE_REQUIRED or VERCEL_ENV', async (t) => {
  for (const env of [{ RELEASE_REQUIRED: '1' }, { VERCEL_ENV: 'production' }, { RELEASE_REQUIRED: '1', SUPABASE_URL: 'http://127.0.0.1:9' }]) {
    const root = workspace(t);
    const result = await run(root, env);
    assert.equal(result.code, 1, JSON.stringify(env));
    assert.match(result.stderr, /SUPABASE_URL|SUPABASE_PUBLISHABLE_KEY/);
    assert.equal(existsSync(releaseFile(root)), false);
  }
});

test('fails when snapshot is invalid', async (t) => {
  const bad = sample();
  bad.articles[0].tr.cover.publicPath = '../../etc/passwd';
  const server = await fakeSupabase(t, (request, response) => json(response, 200, bad));
  const root = workspace(t);
  const result = await run(root, { SUPABASE_URL: server.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /publicPath/);
  assert.equal(existsSync(releaseFile(root)), false);
});

test('fails on an HTTP error even outside production', async (t) => {
  const server = await fakeSupabase(t, (request, response) => json(response, 500, { message: 'boom' }));
  const root = workspace(t);
  const result = await run(root, { SUPABASE_URL: server.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /500/);
  assert.equal(existsSync(releaseFile(root)), false);
});

test('fails when a cover cannot be downloaded', async (t) => {
  const server = await fakeSupabase(t, (request, response) => {
    if (request.url.startsWith('/rest/')) return json(response, 200, sample());
    response.writeHead(500); response.end();
  });
  const root = workspace(t);
  const result = await run(root, { SUPABASE_URL: server.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /news\/iki-dilli-1a2b3c4d\.webp|news\/sadece-tr-5e6f7a8b\.webp/);
  assert.equal(existsSync(releaseFile(root)), false);
});

test('a removed cover (HTTP 404) is dropped with a warning and the build continues', async (t) => {
  const server = await fakeSupabase(t, (request, response) => {
    if (request.url.startsWith('/rest/')) return json(response, 200, sample());
    if (request.url.endsWith('/news/iki-dilli-1a2b3c4d.webp')) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': 'image/webp' }); return response.end(webp);
  });
  const root = workspace(t);
  const result = await run(root, { SUPABASE_URL: server.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_secret_value' });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stderr, /news\/iki-dilli-1a2b3c4d\.webp/);
  assert.doesNotMatch(result.stderr + result.stdout, /sb_publishable_secret_value/);
  const written = JSON.parse(readFileSync(releaseFile(root), 'utf8'));
  const expected = sample();
  expected.articles[0].tr.cover = null;
  expected.articles[0].en.cover = null;
  assert.deepEqual(written, expected);
  assert.deepEqual(covers(root), ['sadece-tr-5e6f7a8b.webp']);
});

test('writes empty release locally without supabase env', async (t) => {
  const root = workspace(t);
  const result = await run(root);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(releaseFile(root), 'utf8')), { releaseId: 0, articles: [] });
  assert.deepEqual(covers(root), []);
});

test('reads the snapshot with the publishable key and downloads public covers', async (t) => {
  const server = await fakeSupabase(t, (request, response) => {
    if (request.method === 'POST' && request.url === '/rest/v1/rpc/get_build_release') return json(response, 200, sample());
    if (request.method === 'GET' && request.url.startsWith('/storage/v1/object/public/media-public/news/')) {
      response.writeHead(200, { 'content-type': 'image/webp' }); return response.end(webp);
    }
    response.writeHead(404); response.end();
  });
  const root = workspace(t);
  const result = await run(root, { SUPABASE_URL: `${server.url}/`, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  assert.equal(result.code, 0, result.stderr);
  const rpc = server.requests.find(request => request.url === '/rest/v1/rpc/get_build_release');
  assert.equal(rpc.method, 'POST');
  assert.equal(rpc.headers.apikey, 'sb_publishable_test');
  assert.match(rpc.headers['content-type'], /application\/json/);
  assert.equal(rpc.body, '{}');
  assert.deepEqual(server.requests.filter(request => request.url.startsWith('/storage/')).map(request => request.url).sort(), [
    '/storage/v1/object/public/media-public/news/iki-dilli-1a2b3c4d.webp',
    '/storage/v1/object/public/media-public/news/sadece-tr-5e6f7a8b.webp',
  ]);
  assert.deepEqual(JSON.parse(readFileSync(releaseFile(root), 'utf8')), sample());
  assert.deepEqual(covers(root), ['iki-dilli-1a2b3c4d.webp', 'sadece-tr-5e6f7a8b.webp']);
  assert.deepEqual(readFileSync(join(root, 'public/assets/news/iki-dilli-1a2b3c4d.webp')), webp);
  assert.deepEqual(readdirSync(join(root, '.release')), ['news.json'], 'no temporary file is left behind');
});

test('copies the sample fixture with RELEASE_FIXTURE=sample or --fixture=sample', async (t) => {
  for (const [env, args] of [[{ RELEASE_FIXTURE: 'sample' }, []], [{}, ['--fixture=sample']]]) {
    const root = workspace(t);
    // The fixture never talks to Supabase, even when its variables are set.
    const result = await run(root, { ...env, SUPABASE_URL: await closedPort(), SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' }, args);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(releaseFile(root), 'utf8')), sample());
    assert.deepEqual(covers(root), ['iki-dilli-1a2b3c4d.webp', 'sadece-tr-5e6f7a8b.webp']);
  }
});

test('a production build refuses the sample fixture', async (t) => {
  for (const env of [{ RELEASE_FIXTURE: 'sample', RELEASE_REQUIRED: '1' }, { RELEASE_FIXTURE: 'sample', VERCEL_ENV: 'production' }]) {
    const root = workspace(t);
    const result = await run(root, env);
    assert.equal(result.code, 1, JSON.stringify(env));
    assert.equal(existsSync(releaseFile(root)), false);
  }
  const root = workspace(t);
  assert.equal((await run(root, { RELEASE_FIXTURE: 'other' })).code, 1, 'unknown fixture names fail');
});
