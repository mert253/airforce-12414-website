import { HSTS } from '../../server/lib/http.js';

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.pathname === '/panel') {
    url.pathname = '/panel/';
    return new Response(null, { status: 308, headers: { Location: url.href, 'Strict-Transport-Security': HSTS } });
  }
  const preview = /^\/panel\/preview(?:\.html|\/)?$/.test(url.pathname);
  if (!preview && !/\.[^/]+$/.test(url.pathname)) url.pathname = '/panel/';
  const asset = await env.ASSETS.fetch(new Request(url, request));
  const response = new Response(asset.body, asset);
  const h = response.headers;
  h.set('Strict-Transport-Security', HSTS);
  h.set('Cache-Control', 'private, no-store');
  h.set('X-Robots-Tag', 'noindex');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'same-origin');
  h.set('X-Frame-Options', preview ? 'SAMEORIGIN' : 'DENY');
  const origin = ['https://gkfhzhxmqazqdqobglhd.supabase.co', 'https://eqqniagvztqevjlqdaao.supabase.co'].find(x => x === env.VITE_SUPABASE_URL) || '';
  h.set('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: ${origin}; connect-src 'self' ${origin}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${preview ? "'self'" : "'none'"}`);
  return response;
}
