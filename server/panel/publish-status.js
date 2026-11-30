// GET /api/panel/publish-status?ids=1,2 (author | publisher): settles the release in flight
// if it is due a check, then reports the requests. This polling is what moves the queue.
import { HttpError, json } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { serverEnv } from '../lib/env.js';
import { badRequest, failOn } from '../lib/member-input.js';
import { checkInFlight, describeError } from '../lib/release-runner.js';

const MAX_IDS = 20;

export function parseIds(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,17}(,[1-9]\d{0,17})*$/.test(raw)) throw badRequest('İstek kimlikleri geçersiz.');
  const ids = [...new Set(raw.split(',').map(Number))];
  if (ids.length > MAX_IDS || ids.some((id) => !Number.isSafeInteger(id))) throw badRequest('İstek kimlikleri geçersiz.');
  return ids;
}

const liveUrl = (siteUrl, row) => {
  if (row.status !== 'live' || row.kind !== 'publish' || !row.articles?.slug) return null;
  return row.lang === 'en' ? `${siteUrl}/en/journal/${row.articles.slug}/` : `${siteUrl}/gunluk/${row.articles.slug}/`;
};

export async function GET(request, env) {
  const member = await requireMember(request, env);
  if (!member.grants.has('author') && !member.grants.has('publisher')) {
    throw new HttpError(403, 'forbidden', 'Bu işlem için yetkiniz yok.');
  }
  const ids = parseIds(new URL(request.url).searchParams.get('ids'));
  const { publicSiteUrl } = serverEnv(env);
  const admin = adminClient(env);

  await checkInFlight(admin, env, new Date());

  const { data, error } = await admin.from('publish_requests')
    .select('id, kind, lang, status, error, articles(slug)').in('id', ids).order('id', { ascending: true });
  failOn(error);
  return json({
    requests: data.map((row) => ({
      id: row.id,
      status: row.status,
      ...describeError(row.status === 'failed' ? row.error : null),
      liveUrl: liveUrl(publicSiteUrl, row),
    })),
  });
}
