// Web-standard response helpers shared by every panel API endpoint.
// Only Fetch API globals here: this module must run unchanged on Node and on edge runtimes.

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function json(body, status = 200, headers = {}) {
  const merged = new Headers(headers);
  merged.set('content-type', 'application/json; charset=utf-8');
  merged.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers: merged });
}

export function problem(status, code, message) {
  return json({ error: { code, message } }, status);
}

export async function readJson(request) {
  let value;
  try {
    value = JSON.parse(await request.text());
  } catch {
    throw new HttpError(400, 'bad_json', 'İstek gövdesi geçerli JSON değil.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'bad_json', 'İstek gövdesi bir JSON nesnesi olmalı.');
  }
  return value;
}
