import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceQueue, checkInFlight, describeError } from './release-runner.js';

const HOOK = 'https://hooks.example.test/deploy/SECRET-HOOK-TOKEN';
const SITE = 'https://site.test';
const env = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
  SUPABASE_SECRET_KEY: 'sk',
  PUBLIC_SITE_URL: SITE,
  DEPLOY_HOOK_URL: HOOK,
};

// Stand-in for the Supabase admin client. rpc(name) answers from `rpc[name]`; from(table)
// returns a chain that records its calls and resolves with `tables[table](chain)`.
function fakeAdmin({ rpc = {}, tables = {} } = {}) {
  const calls = [];
  const admin = {
    calls,
    rpcCalls: (name) => calls.filter((call) => call[0] === 'rpc' && call[1] === name).map((call) => call[2]),
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      const answer = rpc[name];
      return typeof answer === 'function' ? answer(args) : (answer ?? { data: null, error: null });
    },
    from(table) {
      const chain = [];
      const builder = new Proxy({}, {
        get(_, prop) {
          if (prop === 'then') {
            calls.push(['from', table, chain]);
            const result = tables[table] ? tables[table](chain) : { data: [], error: null };
            return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
          }
          return (...args) => { chain.push([prop, ...args]); return builder; };
        },
      });
      return builder;
    },
  };
  return admin;
}

const nullRelease = { data: { id: null, snapshot: null, status: null }, error: null };
const newRelease = (id = 7) => ({ data: { id, snapshot: { releaseId: id, articles: [] }, status: 'building' }, error: null });
const noop = async () => {};

function hook(status = 200) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response('', { status });
  };
  return { calls, fetchImpl };
}

test('advanceQueue: nothing to build when start_next_release returns a row of nulls', async () => {
  const admin = fakeAdmin({ rpc: { start_next_release: nullRelease } });
  const { calls, fetchImpl } = hook();
  assert.equal(await advanceQueue(admin, env, { fetchImpl, ensureCovers: noop }), null);
  assert.equal(calls.length, 0, 'no hook call');
});

test('advanceQueue: also treats a null result or an empty array as nothing to build', async () => {
  for (const data of [null, []]) {
    const admin = fakeAdmin({ rpc: { start_next_release: { data, error: null } } });
    const { calls, fetchImpl } = hook();
    assert.equal(await advanceQueue(admin, env, { fetchImpl, ensureCovers: noop }), null);
    assert.equal(calls.length, 0);
  }
});

test('advanceQueue: makes queued covers public before starting the release', async () => {
  const order = [];
  const admin = fakeAdmin({
    rpc: { start_next_release: () => { order.push('start'); return nullRelease; } },
    tables: { publish_requests: () => ({ data: [{ version_id: 'v1' }, { version_id: 'v2' }, { version_id: 'v1' }], error: null }) },
  });
  let seen;
  await advanceQueue(admin, env, {
    fetchImpl: hook().fetchImpl,
    ensureCovers: async (_admin, ids) => { order.push('covers'); seen = ids; },
  });
  assert.deepEqual(order, ['covers', 'start']);
  assert.deepEqual(seen, ['v1', 'v2']);
  const query = admin.calls.find((call) => call[0] === 'from' && call[1] === 'publish_requests')[2];
  assert.deepEqual(query.filter(([method]) => method === 'eq'), [['eq', 'status', 'queued'], ['eq', 'kind', 'publish']]);
});

test('advanceQueue: a cover step that throws does not block start_next_release', async () => {
  const admin = fakeAdmin({ rpc: { start_next_release: newRelease(9) } });
  const original = console.error;
  console.error = () => {};
  let result;
  try {
    result = await advanceQueue(admin, env, {
      fetchImpl: hook().fetchImpl,
      ensureCovers: async () => { throw new Error('cover download failed: x'); },
    });
  } finally {
    console.error = original;
  }
  assert.deepEqual(result, { releaseId: 9, status: 'building' });
  assert.equal(admin.rpcCalls('start_next_release').length, 1);
});

test('advanceQueue: POSTs the deploy hook without a body and records the trigger time', async () => {
  const admin = fakeAdmin({ rpc: { start_next_release: newRelease(7) } });
  const { calls, fetchImpl } = hook(201);
  assert.deepEqual(await advanceQueue(admin, env, { fetchImpl, ensureCovers: noop }), { releaseId: 7, status: 'building' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, HOOK);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, undefined);
  assert.deepEqual(admin.rpcCalls('mark_release_triggered'), [{ p_release: 7 }]);
  assert.deepEqual(admin.rpcCalls('finish_release'), []);
});

for (const [name, options] of [
  ['a non-2xx answer', { status: 500 }],
  ['a network error', { throws: true }],
  ['a missing hook URL', { missing: true }],
]) {
  test(`advanceQueue: ${name} fails the release with deploy_hook_failed and never leaks the URL`, async () => {
    const admin = fakeAdmin({ rpc: { start_next_release: newRelease(8) } });
    const logged = [];
    const original = { error: console.error, warn: console.warn, log: console.log };
    console.error = console.warn = console.log = (...args) => logged.push(args.map(String).join(' '));
    let result;
    try {
      const fetchImpl = async () => {
        if (options.throws) throw new TypeError(`fetch failed for ${HOOK}`);
        return new Response('', { status: options.status });
      };
      result = await advanceQueue(admin, options.missing ? { ...env, DEPLOY_HOOK_URL: '' } : env, { fetchImpl, ensureCovers: noop });
    } finally {
      Object.assign(console, original);
    }
    assert.deepEqual(result, { releaseId: 8, status: 'failed' });
    assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 8, p_status: 'failed', p_error: 'deploy_hook_failed' }]);
    assert.deepEqual(admin.rpcCalls('mark_release_triggered'), []);
    assert.ok(!JSON.stringify(admin.calls).includes('SECRET-HOOK-TOKEN'), 'hook URL never reaches the database');
    assert.ok(!logged.join('\n').includes('SECRET-HOOK-TOKEN'), 'hook URL never reaches the logs');
  });
}

test('advanceQueue: a database error is thrown, not swallowed', async () => {
  const admin = fakeAdmin({ rpc: { start_next_release: { data: null, error: { message: 'boom' } } } });
  await assert.rejects(advanceQueue(admin, env, { fetchImpl: hook().fetchImpl, ensureCovers: noop }), /boom/);
});

// ---------------------------------------------------------------------------
// checkInFlight
// ---------------------------------------------------------------------------
const NOW = new Date('2026-12-01T10:05:00.000Z');
const building = (extra = {}) => ({
  id: 5, status: 'building', created_at: '2026-12-01T10:00:00.000Z', triggered_at: '2026-12-01T10:00:01.000Z',
  last_checked_at: null, ...extra,
});
const page = (versionId) => `<html><head><meta name="af-content-version" content="${versionId}"></head></html>`;

function site(liveRelease, pages = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    const { pathname } = new URL(url);
    if (pathname === '/release.json') return new Response(JSON.stringify({ releaseId: liveRelease }), { status: 200 });
    if (url.startsWith(HOOK)) return new Response('', { status: 200 });
    return pages[pathname] ? new Response(pages[pathname], { status: 200 }) : new Response('', { status: 404 });
  };
  return { calls, fetchImpl };
}

function inFlightAdmin({ release = building(), claim = true, requests } = {}) {
  return fakeAdmin({
    rpc: {
      claim_release_check: { data: claim, error: null },
      finish_release: { data: true, error: null },
      start_next_release: nullRelease,
    },
    tables: {
      releases: () => ({ data: release, error: null }),
      publish_requests: (chain) => (chain.some(([method, column]) => method === 'eq' && column === 'release_id')
        ? { data: requests ?? [{ kind: 'publish', lang: 'tr', version_id: 'v1', articles: { slug: 'x' } }], error: null }
        : { data: [], error: null }),
    },
  });
}

test('checkInFlight: without a building release it only tries to advance the queue', async () => {
  const admin = inFlightAdmin({ release: null });
  const { calls, fetchImpl } = site(5);
  await checkInFlight(admin, env, NOW, { fetchImpl, ensureCovers: noop, cleanup: noop });
  assert.equal(calls.length, 0, 'no site checks');
  assert.deepEqual(admin.rpcCalls('claim_release_check'), []);
  assert.equal(admin.rpcCalls('start_next_release').length, 1);
});

test('checkInFlight: another poller checked within 10 s → nothing happens', async () => {
  const admin = inFlightAdmin({ claim: false });
  const { calls, fetchImpl } = site(5, { '/gunluk/x/': page('v1') });
  await checkInFlight(admin, env, NOW, { fetchImpl, ensureCovers: noop, cleanup: noop });
  assert.deepEqual(admin.rpcCalls('claim_release_check'), [{ p_release: 5, p_min_seconds: 10 }]);
  assert.equal(calls.length, 0);
  assert.deepEqual(admin.rpcCalls('finish_release'), []);
});

test('checkInFlight: live → finish live, clean public media, then advance the queue', async () => {
  const admin = inFlightAdmin();
  const order = [];
  const { calls, fetchImpl } = site(5, { '/gunluk/x/': page('v1') });
  await checkInFlight(admin, env, NOW, {
    fetchImpl,
    ensureCovers: async () => order.push('covers'),
    cleanup: async () => { order.push('cleanup'); return 0; },
  });
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'live', p_error: null }]);
  assert.deepEqual(order, ['cleanup', 'covers']);
  assert.equal(admin.rpcCalls('start_next_release').length, 1);
  assert.equal(calls[0].url, `${SITE}/release.json?r=5`);
});

test('checkInFlight: pending inside the time limit → nothing is finished', async () => {
  const admin = inFlightAdmin();
  await checkInFlight(admin, env, NOW, { fetchImpl: site(4).fetchImpl, ensureCovers: noop, cleanup: noop });
  assert.deepEqual(admin.rpcCalls('finish_release'), []);
  assert.deepEqual(admin.rpcCalls('start_next_release'), []);
});

test('checkInFlight: wrong version on the live page → failed with the path, then advance', async () => {
  const admin = inFlightAdmin();
  let cleaned = false;
  await checkInFlight(admin, env, NOW, {
    fetchImpl: site(5, { '/gunluk/x/': page('v0') }).fetchImpl,
    ensureCovers: noop,
    cleanup: async () => { cleaned = true; },
  });
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'failed', p_error: 'live_mismatch:/gunluk/x/' }]);
  assert.equal(cleaned, false, 'no cleanup after a failed release');
  assert.equal(admin.rpcCalls('start_next_release').length, 1);
});

test('checkInFlight: still pending after 15 minutes → failed with build_timeout', async () => {
  const admin = inFlightAdmin({ release: building({ triggered_at: '2026-12-01T09:40:00.000Z' }) });
  await checkInFlight(admin, env, NOW, { fetchImpl: site(4).fetchImpl, ensureCovers: noop, cleanup: noop });
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'failed', p_error: 'build_timeout' }]);
  assert.equal(admin.rpcCalls('start_next_release').length, 1);
});

// After a failed live check the site may serve the failed release: rebuild the restored
// live snapshot once, before the queue gets its next release.
function orderedSite(liveRelease, pages, order, hookStatus = 200) {
  return async (url, init) => {
    const { pathname } = new URL(url);
    if (String(url).startsWith(HOOK)) { order.push(`hook:${init.method}`); return new Response('', { status: hookStatus }); }
    if (pathname === '/release.json') return new Response(JSON.stringify({ releaseId: liveRelease }), { status: 200 });
    return pages[pathname] ? new Response(pages[pathname], { status: 200 }) : new Response('', { status: 404 });
  };
}

function orderedAdmin(admin, order) {
  const rpc = admin.rpc.bind(admin);
  admin.rpc = async (name, args) => { order.push(name); return rpc(name, args); };
  return admin;
}

for (const [name, live, pages, release, error] of [
  ['live_mismatch', 5, { '/gunluk/x/': page('v0') }, building(), 'live_mismatch:/gunluk/x/'],
  ['unexpected_release', 6, {}, building(), 'unexpected_release'],
  ['build_timeout', 4, {}, building({ triggered_at: '2026-12-01T09:40:00.000Z' }), 'build_timeout'],
]) {
  test(`checkInFlight: ${name} → restore build POSTed once, after finish_release and before advanceQueue`, async () => {
    const order = [];
    const admin = orderedAdmin(inFlightAdmin({ release }), order);
    await checkInFlight(admin, env, NOW, { fetchImpl: orderedSite(live, pages, order), ensureCovers: noop, cleanup: noop });
    assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'failed', p_error: error }]);
    assert.deepEqual(order, ['claim_release_check', 'finish_release', 'hook:POST', 'start_next_release']);
  });
}

test('checkInFlight: a failing restore build is logged without the URL and changes nothing else', async () => {
  const order = [];
  const logged = [];
  const admin = orderedAdmin(inFlightAdmin(), order);
  const original = console.error;
  console.error = (...args) => logged.push(args.map(String).join(' '));
  try {
    await checkInFlight(admin, env, NOW, {
      fetchImpl: orderedSite(5, { '/gunluk/x/': page('v0') }, order, 500), ensureCovers: noop, cleanup: noop,
    });
  } finally {
    console.error = original;
  }
  assert.deepEqual(order, ['claim_release_check', 'finish_release', 'hook:POST', 'start_next_release']);
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'failed', p_error: 'live_mismatch:/gunluk/x/' }]);
  assert.equal(logged.length, 1, 'the failed restore build is logged');
  assert.ok(!logged.join(' ').includes('SECRET-HOOK-TOKEN'));
});

test('checkInFlight: live → no restore build', async () => {
  const order = [];
  const admin = orderedAdmin(inFlightAdmin(), order);
  await checkInFlight(admin, env, NOW, { fetchImpl: orderedSite(5, { '/gunluk/x/': page('v1') }, order), ensureCovers: noop, cleanup: noop });
  assert.ok(!order.includes('hook:POST'));
});

test('checkInFlight: withdraw requests are checked as absent pages', async () => {
  const admin = inFlightAdmin({ requests: [{ kind: 'withdraw', lang: 'tr', version_id: null, articles: { slug: 'x' } }] });
  const { calls, fetchImpl } = site(5, { '/en/journal/x/': page('v9') });
  await checkInFlight(admin, env, NOW, { fetchImpl, ensureCovers: noop, cleanup: noop });
  assert.deepEqual(calls.slice(1).filter((call) => !call.url.startsWith(HOOK)).map((call) => new URL(call.url).pathname), ['/gunluk/x/', '/en/journal/x/']);
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 5, p_status: 'failed', p_error: 'live_mismatch:/en/journal/x/' }]);
});

test('describeError turns stored codes into the Turkish messages the panel shows', () => {
  assert.deepEqual(describeError(null), { error: null, message: null });
  assert.deepEqual(describeError('deploy_hook_failed'), { error: 'deploy_hook_failed', message: 'Derleme başlatılamadı.' });
  assert.deepEqual(describeError('build_timeout'), { error: 'build_timeout', message: 'Derleme 15 dakikada canlıya çıkmadı.' });
  assert.deepEqual(describeError('live_mismatch:/gunluk/x/'),
    { error: 'live_mismatch', message: 'Canlı sayfada beklenen sürüm görünmedi: /gunluk/x/' });
  assert.equal(describeError('tr_required').error, 'tr_required');
  assert.ok(describeError('tr_required').message);
  assert.deepEqual(describeError('something_new'), { error: 'something_new', message: 'Yayın tamamlanamadı.' });
});

test('advanceQueue: the deploy hook request carries a timeout; a timeout fails like a network error', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(init.signal);
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };
  const admin = fakeAdmin({ rpc: { start_next_release: newRelease(9) } });
  const result = await advanceQueue(admin, env, { fetchImpl, ensureCovers: noop });
  assert.ok(seen[0] instanceof AbortSignal, 'the hook fetch has an abort signal');
  assert.equal(seen[0].aborted, false, 'the signal is a timer, not already aborted');
  assert.deepEqual(result, { releaseId: 9, status: 'failed' });
  assert.deepEqual(admin.rpcCalls('finish_release'), [{ p_release: 9, p_status: 'failed', p_error: 'deploy_hook_failed' }]);
});
