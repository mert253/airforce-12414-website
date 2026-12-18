import test from 'node:test';
import assert from 'node:assert/strict';
import { json, problem, readJson, HttpError, MAX_JSON_BYTES } from './http.js';

test('json sets no-store and content type', async () => {
  const response = json({ ok: true });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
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

test('readJson rejects an oversized body with 413', async () => {
  const request = new Request('http://x/', { method: 'POST', headers: { 'content-length': String(MAX_JSON_BYTES + 1) }, body: '{}' });
  await assert.rejects(readJson(request), { status: 413, code: 'payload_too_large' });
  assert.equal(request.bodyUsed, false);
});

test('readJson rejects non-object JSON with 400 bad_json', async () => {
  for (const body of ['[1]', 'null', '"x"', '']) {
    const request = new Request('http://x/', { method: 'POST', body });
    await assert.rejects(readJson(request), { status: 400, code: 'bad_json' }, body);
  }
});

test('readJson accepts a UTF-8 object split between chunks', async () => {
  const bytes = new TextEncoder().encode('{"name":"Çağrı"}');
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 10));
      controller.enqueue(bytes.subarray(10));
      controller.close();
    },
  });
  const request = new Request('http://x/', { method: 'POST', body, duplex: 'half' });
  assert.deepEqual(await readJson(request), { name: 'Çağrı' });
});

test('readJson enforces its byte budget and stops consuming the stream', async () => {
  const bytes = new Uint8Array(MAX_JSON_BYTES / 2);
  let stopped = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.enqueue(bytes);
      controller.enqueue(new Uint8Array(1));
    },
    cancel() { stopped = true; },
  });
  const request = new Request('http://x/', { method: 'POST', body, duplex: 'half' });
  await assert.rejects(readJson(request), { status: 413, code: 'payload_too_large' });
  assert.equal(stopped, true);
});

test('readJson accepts a complete object at the byte limit', async () => {
  const payload = JSON.stringify({ name: 'a'.repeat(MAX_JSON_BYTES - '{"name":""}'.length) });
  assert.equal(new TextEncoder().encode(payload).length, MAX_JSON_BYTES);
  const request = new Request('http://x/', { method: 'POST', body: payload });
  assert.deepEqual(await readJson(request), JSON.parse(payload));
});
