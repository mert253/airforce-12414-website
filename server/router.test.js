import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApiRequest } from './router.js';
import { HttpError } from './lib/http.js';

const env = {};
const call = (path, method = 'GET', routes) =>
  handleApiRequest(new Request(`http://127.0.0.1:5173${path}`, { method }), env, routes);

test('health returns 200 ok', async () => {
  const response = await call('/api/panel/health');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: true });
});

test('unknown endpoint returns 404 not_found', async () => {
  const response = await call('/api/panel/nope');
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'not_found');
});

test('paths outside /api/panel/<name> return 404 not_found', async () => {
  for (const path of ['/api/other', '/api/panel/', '/api/panel/health/', '/api/panel/Health', '/api/panel/../health', '/panel/health']) {
    const response = await call(path);
    assert.equal(response.status, 404, path);
    assert.equal((await response.json()).error.code, 'not_found', path);
  }
});

test('a method the module does not export returns 405 method_not_allowed', async () => {
  const response = await call('/api/panel/health', 'POST');
  assert.equal(response.status, 405);
  assert.equal((await response.json()).error.code, 'method_not_allowed');
});

test('handlers receive the request and env', async () => {
  const seen = [];
  const routes = { echo: async () => ({ GET: async (request, received) => { seen.push(request.url, received); return new Response('ok'); } }) };
  const response = await call('/api/panel/echo?x=1', 'GET', routes);
  assert.equal(await response.text(), 'ok');
  assert.deepEqual(seen, ['http://127.0.0.1:5173/api/panel/echo?x=1', env]);
});

test('a thrown HttpError becomes its status and code', async () => {
  const routes = { boom: async () => ({ GET: async () => { throw new HttpError(409, 'conflict', 'Çakışma.'); } }) };
  const response = await call('/api/panel/boom', 'GET', routes);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: { code: 'conflict', message: 'Çakışma.' } });
});

test('any other error becomes 500 internal_error without leaking the message', async (t) => {
  t.mock.method(console, 'error', () => {});
  const routes = { boom: async () => ({ GET: async () => { throw new Error('secret detail'); } }) };
  const response = await call('/api/panel/boom', 'GET', routes);
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.error.code, 'internal_error');
  assert.doesNotMatch(JSON.stringify(body), /secret detail/);
  assert.equal(console.error.mock.callCount(), 1);
});

test('the panel endpoints of the member API are registered', async () => {
  const { routes } = await import('./router.js');
  for (const name of ['health', 'invitations', 'accept-invite', 'members', 'publish', 'publish-status']) {
    assert.equal(typeof routes[name], 'function', name);
  }
});
