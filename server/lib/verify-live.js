// Live verification of a release: is the built site serving what the release promised?
// Web APIs only (fetch, URL), so it runs unchanged on Node and on edge runtimes.

const trPath = (slug) => `/gunluk/${slug}/`;
const enPath = (slug) => `/en/journal/${slug}/`;

// One check per page; when several requests of a release touch the same page, the later
// one decides (start_next_release applies requests in id order, so callers pass them so).
export function checksForRequests(requests) {
  const checks = new Map();
  for (const { kind, lang, slug, versionId } of requests) {
    if (kind === 'publish') {
      const path = lang === 'en' ? enPath(slug) : trPath(slug);
      checks.set(path, { path, expect: 'version', versionId });
    } else if (kind === 'withdraw') {
      // Withdrawing TR takes the article down in both languages.
      const paths = lang === 'en' ? [enPath(slug)] : [trPath(slug), enPath(slug)];
      for (const path of paths) checks.set(path, { path, expect: 'absent' });
    }
  }
  return [...checks.values()];
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasMarker = (html, versionId) =>
  new RegExp(`<meta\\s+name="af-content-version"\\s+content="${escapeRegExp(versionId)}"\\s*/?>`).test(html);

// Each request to the live site gives up after 10 s; a timeout counts like a network error.
const TIMEOUT_MS = 10_000;

async function liveReleaseId(siteUrl, releaseId, fetchImpl) {
  try {
    const response = await fetchImpl(`${siteUrl}/release.json?r=${releaseId}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return null;
    const body = await response.json();
    return Number.isInteger(body?.releaseId) ? body.releaseId : null;
  } catch {
    return null;
  }
}

// state: 'pending' while the old release is still served (or the site cannot be read yet),
// 'live' when every check holds, 'failed' with one problem per page that does not.
// A request that gets no answer at all is not a wrong answer: it keeps the release pending,
// and releaseTimedOut() fails it after the time limit.
export async function verifyRelease({ siteUrl, releaseId, checks, fetchImpl = fetch }) {
  const base = String(siteUrl).replace(/\/+$/, '');
  const live = await liveReleaseId(base, releaseId, fetchImpl);
  if (live === null || live < releaseId) return { state: 'pending', problems: [] };
  // Only one release is ever built at a time, so a newer one cannot be live.
  if (live > releaseId) return { state: 'failed', problems: ['unexpected_release'] };

  const problems = [];
  for (const check of checks) {
    let response;
    let html = '';
    try {
      response = await fetchImpl(`${base}${check.path}?r=${releaseId}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      // The timeout also covers reading the body.
      if (check.expect !== 'absent' && response.status === 200) html = await response.text();
      else await response.body?.cancel?.();
    } catch {
      return { state: 'pending', problems: [] };
    }
    if (check.expect === 'absent') {
      if (response.status !== 404) problems.push(check.path);
    } else if (response.status !== 200 || !hasMarker(html, check.versionId)) {
      problems.push(check.path);
    }
  }
  return problems.length ? { state: 'failed', problems } : { state: 'live', problems: [] };
}

export function releaseTimedOut(release, now, limitMs = 900_000) {
  const started = Date.parse(release?.triggered_at || release?.created_at || '');
  if (Number.isNaN(started)) return false;
  return now.getTime() - started > limitMs;
}
