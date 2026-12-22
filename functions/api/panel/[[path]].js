import { HSTS } from '../../../server/lib/http.js';
import { handleApiRequest } from '../../../server/router.js';

export async function onRequest({ request, env }) {
  const result = await handleApiRequest(request, env);
  const response = new Response(result.body, result);
  response.headers.set('Strict-Transport-Security', HSTS);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex');
  return response;
}
