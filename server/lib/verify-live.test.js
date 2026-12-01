import test from 'node:test';
import assert from 'node:assert/strict';
import { checksForRequests, verifyRelease, releaseTimedOut } from './verify-live.js';

const SITE = 'https://site.test';
const page = (versionId) =>
  `<!doctype html><html><head><meta name="af-content-version" content="${versionId}"><title>x</title></head><body></body></html>`;

// A fake fetch serving release.json and pages from a map: path -> { status, body }.
function fakeSite(liveRelease, pages = {}, { failPaths = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    const { pathname } = new URL(url);
    if (failPaths.includes(pathname)) throw new TypeError('fetch failed');
    if (pathname === '/release.json') {
      return new Response(JSON.stringify({ releaseId: liveRelease, builtAt: '2026-12-01T00:00:00.000Z' }), { status: 200 });
    }
    const hit = pages[pathname];
    return hit ? new Response(hit.body ?? '', { status: hit.status ?? 200 }) : new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}

test('checksForRequests: publish tr checks the TR article page for the version', () => {
  assert.deepEqual(checksForRequests([{ kind: 'publish', lang: 'tr', slug: 'x', versionId: 'v1' }]),
    [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }]);
});

test('checksForRequests: publish en checks the EN journal page', () => {
  assert.deepEqual(checksForRequests([{ kind: 'publish', lang: 'en', slug: 'x', versionId: 'v2' }]),
    [{ path: '/en/journal/x/', expect: 'version', versionId: 'v2' }]);
});

test('checksForRequests: withdraw en expects only the EN page gone', () => {
  assert.deepEqual(checksForRequests([{ kind: 'withdraw', lang: 'en', slug: 'x' }]),
    [{ path: '/en/journal/x/', expect: 'absent' }]);
});

test('checksForRequests: withdraw tr removes both languages', () => {
  const checks = checksForRequests([{ kind: 'withdraw', lang: 'tr', slug: 'x' }]);
  assert.deepEqual(checks, [{ path: '/gunluk/x/', expect: 'absent' }, { path: '/en/journal/x/', expect: 'absent' }]);
});

test('checksForRequests: the later request for the same page wins, one check per path', () => {
  const checks = checksForRequests([
    { kind: 'publish', lang: 'en', slug: 'x', versionId: 'v2' },
    { kind: 'withdraw', lang: 'tr', slug: 'x' },
    { kind: 'publish', lang: 'tr', slug: 'y', versionId: 'v3' },
  ]);
  assert.deepEqual(checks, [
    { path: '/en/journal/x/', expect: 'absent' },
    { path: '/gunluk/x/', expect: 'absent' },
    { path: '/gunluk/y/', expect: 'version', versionId: 'v3' },
  ]);
});

test('verifyRelease is pending while the old release is live', async () => {
  const { fetchImpl, calls } = fakeSite(4, { '/gunluk/x/': { body: page('v1') } });
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.deepEqual(result, { state: 'pending', problems: [] });
  assert.equal(calls.length, 1, 'pages are not checked before the release is live');
  assert.equal(calls[0].url, 'https://site.test/release.json?r=5');
  assert.equal(calls[0].init.cache, 'no-store');
});

test('verifyRelease is live when marker matches', async () => {
  const { fetchImpl, calls } = fakeSite(5, { '/gunluk/x/': { body: page('v1') } });
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.deepEqual(result, { state: 'live', problems: [] });
  assert.ok(calls.every((call) => call.init.cache === 'no-store'), 'every request bypasses caches');
  assert.equal(new URL(calls[1].url).pathname, '/gunluk/x/');
});

test('verifyRelease fails when page shows another version', async () => {
  const { fetchImpl } = fakeSite(5, { '/gunluk/x/': { body: page('v0') } });
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.equal(result.state, 'failed');
  assert.match(result.problems[0], /\/gunluk\/x\//);
});

test('verifyRelease fails when a version page answers 404', async () => {
  const { fetchImpl } = fakeSite(5, {});
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.equal(result.state, 'failed');
  assert.match(result.problems[0], /\/gunluk\/x\//);
});

test('verifyRelease fails when withdrawn page still answers 200', async () => {
  const { fetchImpl } = fakeSite(5, { '/gunluk/x/': { body: page('v1') }, '/en/journal/x/': { status: 404 } });
  const result = await verifyRelease({
    siteUrl: SITE, releaseId: 5, fetchImpl,
    checks: [{ path: '/gunluk/x/', expect: 'absent' }, { path: '/en/journal/x/', expect: 'absent' }],
  });
  assert.equal(result.state, 'failed');
  assert.deepEqual(result.problems.length, 1);
  assert.match(result.problems[0], /\/gunluk\/x\//);
});

test('verifyRelease is live when withdrawn pages answer 404', async () => {
  const { fetchImpl } = fakeSite(5, {});
  const result = await verifyRelease({
    siteUrl: SITE, releaseId: 5, fetchImpl,
    checks: [{ path: '/gunluk/x/', expect: 'absent' }, { path: '/en/journal/x/', expect: 'absent' }],
  });
  assert.deepEqual(result, { state: 'live', problems: [] });
});

test('verifyRelease fails with unexpected_release when a newer release is live', async () => {
  const { fetchImpl } = fakeSite(6, { '/gunluk/x/': { body: page('v1') } });
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.deepEqual(result, { state: 'failed', problems: ['unexpected_release'] });
});

test('verifyRelease stays pending when release.json cannot be read', async () => {
  const unreachable = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [], fetchImpl: unreachable }), { state: 'pending', problems: [] });
  const broken = async () => new Response('<html>', { status: 200 });
  assert.deepEqual(await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [], fetchImpl: broken }), { state: 'pending', problems: [] });
  const missing = async () => new Response('nope', { status: 404 });
  assert.deepEqual(await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [], fetchImpl: missing }), { state: 'pending', problems: [] });
});

test('verifyRelease stays pending when a page request itself fails (no answer is not a wrong answer)', async () => {
  const { fetchImpl } = fakeSite(5, {}, { failPaths: ['/gunluk/x/'] });
  const result = await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'absent' }], fetchImpl });
  assert.deepEqual(result, { state: 'pending', problems: [] });
});

test('verifyRelease trims a trailing slash from the site URL', async () => {
  const { fetchImpl, calls } = fakeSite(5, { '/gunluk/x/': { body: page('v1') } });
  await verifyRelease({ siteUrl: `${SITE}/`, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.equal(calls[0].url, 'https://site.test/release.json?r=5');
});

test('releaseTimedOut after 15 minutes from triggered_at', () => {
  const triggered = '2026-12-01T10:00:00.000Z';
  const release = { created_at: '2026-12-01T09:00:00.000Z', triggered_at: triggered };
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:14:59.000Z')), false);
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:15:00.001Z')), true);
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:01:00.000Z'), 60_000), false);
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:01:00.001Z'), 60_000), true);
});

test('releaseTimedOut falls back to created_at when the hook time was never recorded', () => {
  const release = { created_at: '2026-12-01T10:00:00.000Z', triggered_at: null };
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:10:00.000Z')), false);
  assert.equal(releaseTimedOut(release, new Date('2026-12-01T10:16:00.000Z')), true);
});

test('verifyRelease: every live-site request carries a timeout signal', async () => {
  const { fetchImpl, calls } = fakeSite(5, { '/gunluk/x/': { body: page('v1') } });
  await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl });
  assert.equal(calls.length, 2);
  for (const call of calls) assert.ok(call.init.signal instanceof AbortSignal, `${call.url} has an abort signal`);
});

test('verifyRelease: a timeout keeps the release pending, like a network error', async () => {
  const timeout = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  const onRelease = async () => { throw timeout(); };
  assert.deepEqual(await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [], fetchImpl: onRelease }), { state: 'pending', problems: [] });
  const { fetchImpl: site } = fakeSite(5, {});
  const onPage = async (url, init) => { if (new URL(url).pathname === '/gunluk/x/') throw timeout(); return site(url, init); };
  assert.deepEqual(await verifyRelease({ siteUrl: SITE, releaseId: 5, checks: [{ path: '/gunluk/x/', expect: 'version', versionId: 'v1' }], fetchImpl: onPage }),
    { state: 'pending', problems: [] });
});
