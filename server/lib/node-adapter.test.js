import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { toWebRequest, sendWebResponse } from './node-adapter.js';

function fakeIncoming({ method, url, headers, body }) {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  return Object.assign(stream, { method, url, headers });
}

function fakeResponse() {
  const chunks = [];
  const res = new Writable({
    write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); },
  });
  res.statusCode = 200;
  res.headers = {};
  res.setHeader = (name, value) => { res.headers[name.toLowerCase()] = value; };
  res.body = () => Buffer.concat(chunks).toString('utf8');
  return res;
}

test('toWebRequest keeps method, path, query, headers and body', async () => {
  const req = fakeIncoming({
    method: 'POST',
    url: '/api/panel/x?a=1',
    headers: { host: '127.0.0.1:5173', authorization: 'Bearer t', 'content-type': 'application/json' },
    body: '{"k":1}',
  });
  const request = toWebRequest(req, 'http://127.0.0.1:5173');
  assert.equal(request.method, 'POST');
  assert.equal(new URL(request.url).pathname, '/api/panel/x');
  assert.equal(new URL(request.url).searchParams.get('a'), '1');
  assert.equal(request.headers.get('authorization'), 'Bearer t');
  assert.deepEqual(await request.json(), { k: 1 });
});

test('toWebRequest gives GET requests no body', async () => {
  const req = fakeIncoming({ method: 'GET', url: '/api/panel/health', headers: { 'x-multi': ['a', 'b'] } });
  const request = toWebRequest(req, 'http://127.0.0.1:5173');
  assert.equal(request.method, 'GET');
  assert.equal(request.body, null);
  assert.equal(request.headers.get('x-multi'), 'a, b');
});

test('sendWebResponse copies status, headers and body', async () => {
  const res = fakeResponse();
  const finished = new Promise(resolve => res.on('finish', resolve));
  await sendWebResponse(res, new Response('ok', { status: 201, headers: { 'x-test': '1' } }));
  await finished;
  assert.equal(res.statusCode, 201);
  assert.equal(res.headers['x-test'], '1');
  assert.equal(res.body(), 'ok');
});
