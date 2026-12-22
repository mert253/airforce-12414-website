import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from './media-withdrawn.js';

const assetId = '00000000-0000-4000-8000-000000000001';
const env = {
  SUPABASE_URL: 'http://db.test', SUPABASE_PUBLISHABLE_KEY: 'p', SUPABASE_SECRET_KEY: 's',
  PUBLIC_SITE_URL: 'http://site.test', DEPLOY_HOOK_URL: 'http://hook.test/',
};
function run({ grants = ['media'], visibility = 'team', hookOk = true, id = assetId } = {}) {
  const calls = [];
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: visibility && { id, visibility }, error: null }) };
  const request = new Request('http://site.test/api/panel/media-withdrawn', { method: 'POST', body: JSON.stringify({ assetId: id }) });
  const response = POST(request, env, {
    requireMember: async () => ({ grants: new Set(grants) }),
    admin: { from: () => chain },
    cleanup: async () => { calls.push('cleanup'); },
    fetchImpl: async (url, init) => { calls.push(`${init.method} ${url}`); return new Response('', { status: hookOk ? 200 : 500 }); },
  });
  return { response, calls };
}

test('a withdrawn photo loses its public copy before the site is built again', async () => {
  const { response, calls } = run();
  assert.equal((await response).status, 202);
  assert.deepEqual(calls, ['cleanup', 'POST http://hook.test/']);
});

test('refused for other roles, an approved photo, an unknown photo and a bad id', async () => {
  for (const [options, status] of [[{ grants: ['author'] }, 403], [{ visibility: 'approved_external' }, 409], [{ visibility: null }, 404], [{ id: 'x' }, 400]]) {
    const { response, calls } = run(options);
    await assert.rejects(response, { status });
    assert.deepEqual(calls, []);
  }
});

test('a build that does not start is reported, not hidden', async () => {
  await assert.rejects(run({ hookOk: false }).response, { status: 502, code: 'deploy_hook_failed' });
});
