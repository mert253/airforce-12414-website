// Every response of the live host carries HSTS: static pages through public/_headers, and the
// two Pages Functions themselves, because Cloudflare does not apply _headers to them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { HSTS } from './lib/http.js';
import { onRequest as panel } from '../functions/panel/[[path]].js';
import { onRequest as api } from '../functions/api/panel/[[path]].js';

const env = { ASSETS: { fetch: async () => new Response('<!doctype html>') } };
const hsts = (response) => response.headers.get('strict-transport-security');
const get = (handler, path) => handler({ request: new Request(`https://team12414.com${path}`), env });

test('HSTS covers this host only: subdomains were not audited', () => {
  assert.equal(HSTS, 'max-age=31536000');
});

test('static pages send HSTS', async () => {
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(headers.replaceAll('\r', ''), new RegExp(`^/\\*\\n  Strict-Transport-Security: ${HSTS}$`, 'm'));
});

test('panel pages and the /panel redirect send HSTS', async () => {
  assert.equal(hsts(await get(panel, '/panel/')), HSTS);
  const redirect = await get(panel, '/panel');
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), 'https://team12414.com/panel/');
  assert.equal(hsts(redirect), HSTS);
});

test('panel API responses send HSTS, errors included', async () => {
  const response = await get(api, '/api/panel/yok');
  assert.equal(response.status, 404);
  assert.equal(hsts(response), HSTS);
});
