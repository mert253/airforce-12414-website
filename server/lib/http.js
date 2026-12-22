// Web-standard response helpers shared by every panel API endpoint.
// Only Fetch API globals here: this module must run unchanged on Node and on edge runtimes.

// Browsers remember to use HTTPS for a year. No includeSubDomains: the subdomains are not audited.
export const HSTS = 'max-age=31536000';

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
  merged.set('x-content-type-options', 'nosniff');
  merged.set('x-robots-tag', 'noindex');
  return new Response(JSON.stringify(body), { status, headers: merged });
}

export function problem(status, code, message) {
  return json({ error: { code, message } }, status);
}

// Panel commands don't upload files. Bound the number of bytes accepted, including
// streamed bodies without a Content-Length header.
export const MAX_JSON_BYTES = 16 * 1024;
const bodyTooLarge = () => new HttpError(413, 'payload_too_large', 'İstek gövdesi çok büyük.');

export async function readJson(request) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) throw bodyTooLarge();
  const reader = request.body?.getReader();
  let value;
  try {
    let size = 0;
    let text = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    while (reader) {
      const { done, value: bytes } = await reader.read();
      if (done) break;
      size += bytes.byteLength;
      if (size > MAX_JSON_BYTES) throw bodyTooLarge();
      text += decoder.decode(bytes, { stream: true });
    }
    value = JSON.parse(text + decoder.decode());
  } catch (error) {
    if (reader) void reader.cancel().catch(() => {});
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'bad_json', 'İstek gövdesi geçerli JSON değil.');
  } finally {
    reader?.releaseLock();
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'bad_json', 'İstek gövdesi bir JSON nesnesi olmalı.');
  }
  return value;
}
