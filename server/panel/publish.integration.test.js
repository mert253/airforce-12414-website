// Publishing against a local Supabase stack (`supabase start`; CI's db job), with a fake
// deploy hook and a fake live site on 127.0.0.1. Skipped unless SUPABASE_URL points at
// 127.0.0.1. The fake hook "builds" the site from public.get_build_release(), the same
// snapshot the real build reads, and serves release.json plus one page per live article
// carrying the af-content-version marker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { handleApiRequest } from '../router.js';

const local = /^http:\/\/127\.0\.0\.1[:/]/.test(process.env.SUPABASE_URL || '');
const skip = local ? false : 'needs a local Supabase stack (SUPABASE_URL=http://127.0.0.1:…)';
test('CI runs these tests against the local stack', { skip: process.env.PANEL_DB_CI ? false : 'only in the CI db job' }, () => {
  assert.ok(local, 'SUPABASE_URL must point at the local stack in the db job');
});

const SEED_PASSWORD = 'panel-dev-sifre';
const PUBLISHER_ID = '00000000-0000-4000-8000-000000000003';
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, options);

// ---------------------------------------------------------------------------
// Fake live site and deploy hook
// ---------------------------------------------------------------------------
// hook.mode: 'build' applies the snapshot at once, 'defer' remembers it for later,
// 'stale' bumps release.json but keeps the old pages (a broken build), 'fail' answers 500.
const site = { releaseId: 0, pages: new Map(), deferred: null };
const hook = { mode: 'build', calls: 0, bodies: [] };

function applySnapshot(snapshot, { pages = true } = {}) {
  site.releaseId = snapshot.releaseId;
  if (!pages) return;
  site.pages = new Map();
  for (const article of snapshot.articles) {
    site.pages.set(`/gunluk/${article.slug}/`, article.tr.versionId);
    if (article.en) site.pages.set(`/en/journal/${article.slug}/`, article.en.versionId);
  }
}

async function buildSnapshot() {
  const { data, error } = await service().rpc('get_build_release');
  if (error) throw new Error(error.message);
  return data;
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      Promise.resolve(handler(req, res)).catch((error) => { res.statusCode = 500; res.end(String(error)); });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

let siteServer;
let hookServer;
const env = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
};

test.before(async () => {
  if (skip) return;
  siteServer = await listen((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/release.json') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ releaseId: site.releaseId, builtAt: new Date().toISOString() }));
    }
    const versionId = site.pages.get(pathname);
    if (!versionId) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(`<!doctype html><html><head><meta name="af-content-version" content="${versionId}"></head><body></body></html>`);
  });
  hookServer = await listen(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    hook.calls += 1;
    hook.bodies.push({ method: req.method, body });
    if (hook.mode === 'fail') { res.statusCode = 500; return res.end('boom'); }
    const snapshot = await buildSnapshot();
    if (hook.mode === 'build') applySnapshot(snapshot);
    else if (hook.mode === 'defer') site.deferred = snapshot;
    else if (hook.mode === 'stale') applySnapshot(snapshot, { pages: false });
    res.statusCode = 201;
    return res.end('{"job":{"state":"PENDING"}}');
  });
  env.PUBLIC_SITE_URL = `http://127.0.0.1:${siteServer.address().port}`;
  env.DEPLOY_HOOK_URL = `http://127.0.0.1:${hookServer.address().port}/hooks/deploy/TEST-HOOK-SECRET`;
});

test.after(() => {
  siteServer?.close();
  hookServer?.close();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function signIn(email) {
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, options);
  const { data, error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  return error ? null : { jwt: data.session.access_token, client };
}

async function call(method, path, { jwt, body } = {}) {
  const headers = {};
  if (jwt) headers.authorization = `Bearer ${jwt}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await handleApiRequest(new Request(`http://127.0.0.1:4173${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}

const state = {};
const slug = (name) => `yayin-${name}-${crypto.randomUUID().slice(0, 6)}`;

async function article(name) {
  const { data, error } = await service().from('articles')
    .insert({ slug: slug(name), category: 'Takımdan', created_by: PUBLISHER_ID }).select('id, slug').single();
  assert.equal(error, null, error?.message);
  return data;
}

async function version(articleId, lang, { status = 'approved', title = 'Deneme', cover = null } = {}) {
  const { data, error } = await service().from('article_versions').insert({
    article_id: articleId, lang, status, title, summary: `${title} özeti`, paragraphs: [`${title} metni`],
    publish_date: '2026-12-20', author_id: PUBLISHER_ID,
    cover_asset_id: cover, cover_alt: cover ? 'Kapak açıklaması' : '',
    reviewed_by: status === 'approved' ? PUBLISHER_ID : null,
    reviewed_at: status === 'approved' ? new Date().toISOString() : null,
  }).select('id').single();
  assert.equal(error, null, error?.message);
  return data.id;
}

const publish = (articleId, lang, versionId, key = crypto.randomUUID(), jwt = state.publisher.jwt) =>
  call('POST', '/api/panel/publish', { jwt, body: { idempotencyKey: key, kind: 'publish', articleId, lang, versionId } });
const withdraw = (articleId, lang, key = crypto.randomUUID()) =>
  call('POST', '/api/panel/publish', { jwt: state.publisher.jwt, body: { idempotencyKey: key, kind: 'withdraw', articleId, lang } });

// The status endpoint verifies at most every 10 s per release; tests skip that wait.
async function status(ids, jwt = state.publisher.jwt) {
  const { error } = await service().from('releases').update({ last_checked_at: null }).eq('status', 'building');
  assert.equal(error, null, error?.message);
  return call('GET', `/api/panel/publish-status?ids=${ids.join(',')}`, { jwt });
}

async function requestRow(id) {
  const { data } = await service().from('publish_requests').select('*').eq('id', id).single();
  return data;
}

async function releaseCount() {
  const { count } = await service().from('releases').select('id', { count: 'exact', head: true });
  return count;
}

async function liveVersion(articleId, lang) {
  const { data } = await service().from('desired_live').select('version_id').eq('article_id', articleId).eq('lang', lang).maybeSingle();
  return data?.version_id ?? null;
}

const byId = (response, id) => response.body.requests.find((row) => row.id === id);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
test('seed users sign in; no release is in flight', { skip }, async () => {
  state.publisher = await signIn('yayin@example.test');
  state.author = await signIn('yazar@example.test');
  state.member = await signIn('uye@example.test');
  state.media = await signIn('medya@example.test');
  assert.ok(state.publisher && state.author && state.member && state.media);
  const { count } = await service().from('releases').select('id', { count: 'exact', head: true }).eq('status', 'building');
  assert.equal(count, 0);
});

test('non-publisher gets 403', { skip }, async () => {
  const a = await article('yetki');
  const v = await version(a.id, 'tr');
  for (const who of [state.author, state.member]) {
    const response = await publish(a.id, 'tr', v, crypto.randomUUID(), who.jwt);
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'forbidden');
  }
  assert.equal((await call('POST', '/api/panel/publish', { body: {} })).status, 401);
  const { count } = await service().from('publish_requests').select('id', { count: 'exact', head: true }).eq('article_id', a.id);
  assert.equal(count, 0, 'no request was opened');
  assert.equal((await status([1], state.member.jwt)).status, 403, 'a member without author/publisher cannot read status');
  assert.equal((await status([1], state.author.jwt)).status, 200, 'an author can read status');
});

test('invalid requests are refused before anything is queued', { skip }, async () => {
  const a = await article('gecersiz');
  const other = await article('baska');
  const draft = await version(a.id, 'tr', { status: 'draft' });
  const otherVersion = await version(other.id, 'tr');
  const en = await version(a.id, 'en');

  const malformed = await call('POST', '/api/panel/publish', { jwt: state.publisher.jwt, body: { idempotencyKey: 'x', kind: 'publish' } });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'bad_request');

  const notApproved = await publish(a.id, 'tr', draft);
  assert.equal(notApproved.status, 400);
  assert.equal(notApproved.body.error.code, 'version_not_approved');
  const wrongArticle = await publish(a.id, 'tr', otherVersion);
  assert.equal(wrongArticle.body.error.code, 'version_not_approved');
  const wrongLang = await publish(a.id, 'tr', en);
  assert.equal(wrongLang.body.error.code, 'version_not_approved');

  const trFirst = await publish(a.id, 'en', en);
  assert.equal(trFirst.status, 400);
  assert.equal(trFirst.body.error.code, 'tr_required');

  const unknown = await withdraw(crypto.randomUUID(), 'tr');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'article_not_found');

  const { count } = await service().from('publish_requests').select('id', { count: 'exact', head: true }).in('article_id', [a.id, other.id]);
  assert.equal(count, 0);
});

test('double tap with same idempotency key creates one request and one release', { skip }, async () => {
  hook.mode = 'defer';
  const a = await article('cift');
  const v = await version(a.id, 'tr', { title: 'Çift dokunuş' });
  const key = crypto.randomUUID();
  const releasesBefore = await releaseCount();
  const hooksBefore = hook.calls;

  const [first, second] = await Promise.all([publish(a.id, 'tr', v, key), publish(a.id, 'tr', v, key)]);
  assert.equal(first.status, 202, first.text);
  assert.equal(second.status, 202, second.text);
  assert.equal(first.body.requestId, second.body.requestId);
  assert.ok(['building', 'queued'].includes(first.body.status), first.text);

  const third = await call('POST', '/api/panel/publish', {
    jwt: state.publisher.jwt, body: { idempotencyKey: key, kind: 'withdraw', articleId: a.id, lang: 'tr' },
  });
  assert.equal(third.status, 202);
  assert.equal(third.body.requestId, first.body.requestId, 'the same key returns the existing request even with another body');

  const { data: rows } = await service().from('publish_requests').select('id').eq('idempotency_key', key);
  assert.equal(rows.length, 1);
  assert.equal(await releaseCount(), releasesBefore + 1, 'one release');
  assert.equal(hook.calls, hooksBefore + 1, 'one deploy hook call');
  assert.deepEqual(hook.bodies.at(-1), { method: 'POST', body: '' }, 'the hook is a bare POST');

  // The desk's version history reads audit rows by article (target_type 'article').
  const { data: audit } = await service().from('audit_log').select('action, actor, details')
    .eq('target_type', 'article').eq('target_id', a.id);
  assert.deepEqual(audit, [{
    action: 'publish.request', actor: PUBLISHER_ID, details: { requestId: first.body.requestId, lang: 'tr', versionId: v },
  }]);

  hook.mode = 'build';
  applySnapshot(site.deferred);
  const live = await status([first.body.requestId]);
  assert.equal(live.status, 200, live.text);
  assert.deepEqual(byId(live, first.body.requestId), {
    id: first.body.requestId, status: 'live', error: null, message: null, liveUrl: `${env.PUBLIC_SITE_URL}/gunluk/${a.slug}/`,
  });
  const release = await service().from('releases').select('status, verified_at, triggered_at')
    .eq('id', (await requestRow(first.body.requestId)).release_id).single();
  assert.equal(release.data.status, 'live');
  assert.ok(release.data.triggered_at && release.data.verified_at);
  assert.ok(!live.text.includes('TEST-HOOK-SECRET') && !first.text.includes('TEST-HOOK-SECRET'), 'hook URL never returned');
  state.liveArticle = { ...a, versionId: v };
});

test('second request waits and goes live in the next release', { skip }, async () => {
  hook.mode = 'defer';
  const a = await article('ilk');
  const b = await article('ikinci');
  const va = await version(a.id, 'tr', { title: 'İlk' });
  const vb = await version(b.id, 'tr', { title: 'İkinci' });

  const first = await publish(a.id, 'tr', va);
  assert.equal(first.body.status, 'building', first.text);
  const second = await publish(b.id, 'tr', vb);
  assert.equal(second.status, 202, second.text);
  assert.equal(second.body.status, 'queued', 'waits while another release is building');

  const pending = await status([first.body.requestId, second.body.requestId]);
  assert.equal(byId(pending, first.body.requestId).status, 'building', 'not live until the site shows it');
  assert.equal(byId(pending, second.body.requestId).status, 'queued');

  hook.mode = 'build';
  applySnapshot(site.deferred);
  const after = await status([first.body.requestId, second.body.requestId]);
  assert.equal(byId(after, first.body.requestId).status, 'live');
  assert.equal(byId(after, second.body.requestId).status, 'building', 'the next release started right after');

  const done = await status([second.body.requestId]);
  assert.equal(byId(done, second.body.requestId).status, 'live');
  assert.equal(byId(done, second.body.requestId).liveUrl, `${env.PUBLIC_SITE_URL}/gunluk/${b.slug}/`);
  const [ra, rb] = await Promise.all([requestRow(first.body.requestId), requestRow(second.body.requestId)]);
  assert.ok(rb.release_id > ra.release_id, 'the second request went out in a later release');
});

test('failed build keeps previous live release and allows retry with a new key', { skip }, async () => {
  const { liveArticle } = state;
  const lastLive = (await buildSnapshot()).releaseId;
  const v2 = await version(liveArticle.id, 'tr', { title: 'Güncel' });

  hook.mode = 'fail';
  const failed = await publish(liveArticle.id, 'tr', v2);
  assert.equal(failed.status, 202, failed.text);
  assert.equal(failed.body.status, 'failed');
  const report = await status([failed.body.requestId]);
  assert.deepEqual(byId(report, failed.body.requestId), {
    id: failed.body.requestId, status: 'failed', error: 'deploy_hook_failed', message: 'Derleme başlatılamadı.', liveUrl: null,
  });
  assert.ok(!report.text.includes('TEST-HOOK-SECRET'));
  assert.equal((await buildSnapshot()).releaseId, lastLive, 'deploy_hook_failed keeps the previous live release in get_build_release');
  assert.equal(await liveVersion(liveArticle.id, 'tr'), liveArticle.versionId, 'desired_live is back on the live version');
  const { data: statuses } = await service().from('article_versions').select('id, status').in('id', [liveArticle.versionId, v2]);
  assert.ok(statuses.every((row) => row.status === 'approved'), 'both versions are approved again');

  hook.mode = 'build';
  const retry = await publish(liveArticle.id, 'tr', v2);
  assert.notEqual(retry.body.requestId, failed.body.requestId);
  assert.equal(retry.body.status, 'building');
  const live = await status([retry.body.requestId]);
  assert.equal(byId(live, retry.body.requestId).status, 'live');
  assert.equal(site.pages.get(`/gunluk/${liveArticle.slug}/`), v2);
  state.liveArticle.versionId = v2;
});

test('a build that does not show the version fails, names the page and rolls back', { skip }, async () => {
  const { liveArticle } = state;
  const lastLive = (await buildSnapshot()).releaseId;
  const v3 = await version(liveArticle.id, 'tr', { title: 'Bozuk derleme' });

  hook.mode = 'stale';
  const request = await publish(liveArticle.id, 'tr', v3);
  assert.equal(request.body.status, 'building');
  const brokenRelease = site.releaseId;
  assert.ok(brokenRelease > lastLive, 'the broken build is live on the fake site');
  const hooksBefore = hook.calls;
  // The restore build after the failed check is a real build of the restored snapshot.
  hook.mode = 'build';
  const report = await status([request.body.requestId]);
  const row = byId(report, request.body.requestId);
  assert.equal(row.status, 'failed');
  assert.equal(row.error, 'live_mismatch');
  assert.equal(row.message, `Canlı sayfada beklenen sürüm görünmedi: /gunluk/${liveArticle.slug}/`);
  assert.equal((await buildSnapshot()).releaseId, lastLive);
  assert.equal(await liveVersion(liveArticle.id, 'tr'), liveArticle.versionId);
  assert.equal(hook.calls, hooksBefore + 1, 'one restore build was triggered');
  assert.equal(site.releaseId, lastLive, 'the site is rebuilt from the previous live release');
  assert.equal(site.pages.get(`/gunluk/${liveArticle.slug}/`), liveArticle.versionId);
  assert.ok(!report.text.includes('TEST-HOOK-SECRET'));
});

test('a cover whose private original is missing fails only its own request', { skip }, async () => {
  hook.mode = 'build';
  const admin = service();
  const { data: asset, error } = await admin.from('media_assets').insert({
    private_path: `drafts/${PUBLISHER_ID}/${crypto.randomUUID()}.webp`, mime: 'image/webp', width: 1200, height: 800,
    uploaded_by: PUBLISHER_ID,
  }).select('id').single();
  assert.equal(error, null, error?.message);
  const approve = await state.media.client.from('media_assets')
    .update({ visibility: 'approved_external', consent_ref: 'VELI-IZIN-2' }).eq('id', asset.id).select('id');
  assert.equal(approve.error, null, approve.error?.message);

  const broken = await article('kayip-kapak');
  const brokenRequest = await publish(broken.id, 'tr', await version(broken.id, 'tr', { title: 'Kayıp kapak', cover: asset.id }));
  assert.equal(brokenRequest.status, 202, brokenRequest.text);
  assert.equal(brokenRequest.body.status, 'failed');
  const report = await status([brokenRequest.body.requestId]);
  assert.equal(report.status, 200, report.text);
  assert.equal(byId(report, brokenRequest.body.requestId).error, 'cover_not_public');

  const fine = await article('saglam');
  const fineRequest = await publish(fine.id, 'tr', await version(fine.id, 'tr', { title: 'Sağlam' }));
  assert.equal(fineRequest.status, 202, fineRequest.text);
  assert.equal(byId(await status([fineRequest.body.requestId]), fineRequest.body.requestId).status, 'live');
});

test('withdrawing TR takes both languages down; EN publish works once TR is live', { skip }, async () => {
  hook.mode = 'build';
  const a = await article('geri-cek');
  const tr = await version(a.id, 'tr', { title: 'Geri çekilecek' });
  const en = await version(a.id, 'en', { title: 'To be withdrawn' });
  const first = await publish(a.id, 'tr', tr);
  assert.equal(byId(await status([first.body.requestId]), first.body.requestId).status, 'live');
  const english = await publish(a.id, 'en', en);
  assert.equal(english.status, 202, english.text);
  const englishLive = byId(await status([english.body.requestId]), english.body.requestId);
  assert.equal(englishLive.status, 'live');
  assert.equal(englishLive.liveUrl, `${env.PUBLIC_SITE_URL}/en/journal/${a.slug}/`);

  const down = await withdraw(a.id, 'tr');
  assert.equal(down.status, 202, down.text);
  const downLive = byId(await status([down.body.requestId]), down.body.requestId);
  assert.equal(downLive.status, 'live');
  assert.equal(downLive.liveUrl, null, 'withdraw requests have no live URL');
  assert.equal(site.pages.has(`/gunluk/${a.slug}/`), false);
  assert.equal(site.pages.has(`/en/journal/${a.slug}/`), false);
  const { data: audit } = await service().from('audit_log').select('action, details')
    .eq('target_type', 'article').eq('target_id', a.id).order('id', { ascending: true });
  assert.deepEqual(audit.map((row) => [row.action, row.details.lang, row.details.requestId]), [
    ['publish.request', 'tr', first.body.requestId],
    ['publish.request', 'en', english.body.requestId],
    ['withdraw.request', 'tr', down.body.requestId],
  ]);
});

test('approved JPEG cover is copied to media-public; withdrawn consent removes the copy', { skip }, async () => {
  hook.mode = 'build';
  const admin = service();
  const privatePath = `drafts/${PUBLISHER_ID}/${crypto.randomUUID()}.jpg`;
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  const upload = await admin.storage.from('media-private').upload(privatePath, new Blob([bytes], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
  assert.equal(upload.error, null, upload.error?.message);
  const { data: asset, error } = await admin.from('media_assets').insert({
    private_path: privatePath, mime: 'image/jpeg', width: 1600, height: 900, uploaded_by: PUBLISHER_ID,
  }).select('id').single();
  assert.equal(error, null, error?.message);
  const approve = await state.media.client.from('media_assets')
    .update({ visibility: 'approved_external', consent_ref: 'VELI-IZIN-1' }).eq('id', asset.id).select('id');
  assert.equal(approve.error, null, approve.error?.message);
  assert.equal(approve.data.length, 1);

  const a = await article('kapak');
  const v = await version(a.id, 'tr', { title: 'Kapaklı', cover: asset.id });
  const request = await publish(a.id, 'tr', v);
  assert.equal(request.body.status, 'building', request.text);
  const { data: published } = await admin.from('media_assets').select('public_path').eq('id', asset.id).single();
  assert.match(published.public_path, new RegExp(`^news/${asset.id}-[0-9a-f]{8}\\.jpg$`));
  const copy = await admin.storage.from('media-public').download(published.public_path);
  assert.equal(copy.error, null, 'the public copy exists');
  assert.deepEqual(new Uint8Array(await copy.data.arrayBuffer()), bytes);
  const snapshot = await buildSnapshot();
  assert.equal(snapshot.articles.find((item) => item.slug === a.slug).tr.cover.publicPath, published.public_path);
  assert.equal(byId(await status([request.body.requestId]), request.body.requestId).status, 'live');

  const revoke = await state.media.client.from('media_assets').update({ visibility: 'team' }).eq('id', asset.id).select('id');
  assert.equal(revoke.error, null, revoke.error?.message);
  // Any release that goes live runs the cleanup.
  const other = await article('temizlik');
  const next = await publish(other.id, 'tr', await version(other.id, 'tr', { title: 'Temizlik' }));
  assert.equal(byId(await status([next.body.requestId]), next.body.requestId).status, 'live');
  const { data: cleaned } = await admin.from('media_assets').select('public_path').eq('id', asset.id).single();
  assert.equal(cleaned.public_path, null, 'public_path cleared although the article still uses the photo');
  const gone = await admin.storage.from('media-public').download(published.public_path);
  assert.ok(gone.error, 'the public copy is deleted');
});

test('publish-status validates ids', { skip }, async () => {
  for (const query of ['', 'ids=', 'ids=a', 'ids=1,,2', `ids=${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}`]) {
    const response = await call('GET', `/api/panel/publish-status?${query}`, { jwt: state.publisher.jwt });
    assert.equal(response.status, 400, query);
  }
  const unknown = await status([999999999]);
  assert.deepEqual(unknown.body, { requests: [] });
});
