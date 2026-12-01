import test from 'node:test';
import assert from 'node:assert/strict';
import { json, problem, readJson, HttpError } from './http.js';

test('json sets no-store and content type', async () => {
  const response = json({ ok: true });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(await response.json(), { ok: true });
});

test('json accepts a status and extra headers but keeps no-store', async () => {
  const response = json({ a: 1 }, 201, { 'x-extra': 'y', 'Cache-Control': 'max-age=60' });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('x-extra'), 'y');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('problem wraps code and message in an error object', async () => {
  const response = problem(404, 'not_found', 'Yok.');
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: { code: 'not_found', message: 'Yok.' } });
});

test('readJson parses a JSON body', async () => {
  const request = new Request('http://x/', { method: 'POST', body: '{"a":1}' });
  assert.deepEqual(await readJson(request), { a: 1 });
});

test('readJson rejects broken json with 400 bad_json', async () => {
  const request = new Request('http://x/', { method: 'POST', body: '{broken' });
  await assert.rejects(readJson(request), error => {
    assert.ok(error instanceof HttpError);
    assert.ok(error instanceof Error);
    assert.equal(error.status, 400);
    assert.equal(error.code, 'bad_json');
    return true;
  });
});

test('readJson rejects non-object JSON with 400 bad_json', async () => {
  for (const body of ['[1]', 'null', '"x"', '']) {
    const request = new Request('http://x/', { method: 'POST', body });
    await assert.rejects(readJson(request), { status: 400, code: 'bad_json' }, body);
  }
});
