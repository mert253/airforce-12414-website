// Hosting-independent entry for the panel API: (Request, env) -> Response.
// Endpoints are listed explicitly so only these modules are reachable from a URL.
import { HttpError, problem } from './lib/http.js';

export const routes = {
  health: () => import('./panel/health.js'),
  'media-withdrawn': () => import('./panel/media-withdrawn.js'),
  members: () => import('./panel/members.js'),
  'member-password': () => import('./panel/member-password.js'),
  publish: () => import('./panel/publish.js'),
  'publish-status': () => import('./panel/publish-status.js'),
};

const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);

export async function handleApiRequest(request, env, table = routes) {
  const match = /^\/api\/panel\/([a-z-]+)$/.exec(new URL(request.url).pathname);
  const load = match && Object.hasOwn(table, match[1]) ? table[match[1]] : null;
  if (!load) return problem(404, 'not_found', 'Böyle bir uç nokta yok.');
  try {
    const module = await load();
    const handler = METHODS.has(request.method) ? module[request.method] : undefined;
    if (typeof handler !== 'function') return problem(405, 'method_not_allowed', 'Bu yöntem desteklenmiyor.');
    return await handler(request, env);
  } catch (error) {
    if (error instanceof HttpError) return problem(error.status, error.code, error.message);
    console.error('[panel api]', error);
    return problem(500, 'internal_error', 'Beklenmeyen bir hata oluştu.');
  }
}
