// The publish queue: starts one release at a time, triggers the site build and watches
// the live site until the release is verified, fails or times out. There is no background
// worker: the queue moves only when the panel calls /api/panel/publish or
// /api/panel/publish-status. Every state change is one SQL function (atomic), see
// supabase/migrations/20261215000100_release_runner.sql.
import { serverEnv } from './env.js';
import { checksForRequests, releaseTimedOut, verifyRelease } from './verify-live.js';
import { cleanupPublicMedia, ensurePublicCovers } from './public-media.js';

const CHECK_INTERVAL_SECONDS = 10;

const MESSAGES = {
  deploy_hook_failed: 'Derleme başlatılamadı.',
  build_timeout: 'Derleme 15 dakikada canlıya çıkmadı.',
  live_mismatch: 'Canlı sayfada beklenen sürüm görünmedi: ',
  unexpected_release: 'Canlı sitede beklenmeyen bir yayın paketi göründü.',
  tr_required: 'Önce Türkçe sürüm yayında olmalı.',
  version_not_approved: 'Bu sürüm onaylı değil.',
  version_mismatch: 'Sürüm bu habere ve dile ait değil.',
  cover_not_approved: 'Kapak fotoğrafının dış kullanım onayı yok.',
  cover_not_public: 'Kapak fotoğrafı yayına hazırlanamadı.',
};

// Stored error -> { error: code, message: Turkish text for the panel }. live_mismatch is
// stored as `live_mismatch:<path>` so the message can name the page.
export function describeError(stored) {
  if (!stored) return { error: null, message: null };
  const [code, ...rest] = String(stored).split(':');
  if (code === 'live_mismatch') return { error: code, message: `${MESSAGES.live_mismatch}${rest.join(':')}` };
  return { error: code, message: MESSAGES[code] ?? 'Yayın tamamlanamadı.' };
}

function check(result, what) {
  if (result.error) throw new Error(`${what} failed: ${result.error.message}`);
  return result.data;
}

const finish = async (admin, releaseId, status, error = null) =>
  check(await admin.rpc('finish_release', { p_release: releaseId, p_status: status, p_error: error }), 'finish_release');

const TIMEOUT_MS = 10_000;

// POST to the generic build hook, no body, at most 10 s. Never logs or returns the URL: any failure (a timeout too) is
// reduced to false.
export async function triggerBuild(hookUrl, fetchImpl) {
  if (!hookUrl) return false;
  try {
    const response = await fetchImpl(hookUrl, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    await response.body?.cancel?.();
    return response.ok;
  } catch {
    return false;
  }
}

export async function advanceQueue(admin, env, { fetchImpl = fetch, ensureCovers = ensurePublicCovers } = {}) {
  const { deployHookUrl } = serverEnv(env);
  const queued = check(await admin.from('publish_requests').select('version_id')
    .eq('status', 'queued').eq('kind', 'publish'), 'queue lookup');
  try {
    await ensureCovers(admin, [...new Set(queued.map((row) => row.version_id).filter(Boolean))]);
  } catch (error) {
    // A cover that is not public fails only its own request inside start_next_release.
    console.error('[release] covers not prepared', error?.message ?? error);
  }

  const data = check(await admin.rpc('start_next_release'), 'start_next_release');
  // "No release" comes back as a row of nulls (a composite-returning function).
  const release = Array.isArray(data) ? data[0] : data;
  if (release?.id == null) return null;

  if (!(await triggerBuild(deployHookUrl, fetchImpl))) {
    await finish(admin, release.id, 'failed', 'deploy_hook_failed');
    return { releaseId: release.id, status: 'failed' };
  }
  check(await admin.rpc('mark_release_triggered', { p_release: release.id }), 'mark_release_triggered');
  return { releaseId: release.id, status: 'building' };
}

export async function checkInFlight(admin, env, now = new Date(), {
  fetchImpl = fetch, ensureCovers = ensurePublicCovers, cleanup = cleanupPublicMedia,
} = {}) {
  const { publicSiteUrl, deployHookUrl } = serverEnv(env);
  const options = { fetchImpl, ensureCovers };
  const release = check(await admin.from('releases').select('id, created_at, triggered_at, last_checked_at')
    .eq('status', 'building').order('id', { ascending: true }).limit(1).maybeSingle(), 'release lookup');
  if (!release) {
    // Nothing in flight: requests may still be waiting (e.g. an earlier call stopped
    // half-way), so give them their release.
    await advanceQueue(admin, env, options);
    return;
  }

  // Only one poller per interval verifies; the others answer from the database.
  const claimed = check(await admin.rpc('claim_release_check', {
    p_release: release.id, p_min_seconds: CHECK_INTERVAL_SECONDS,
  }), 'claim_release_check');
  if (claimed !== true) return;

  const requests = check(await admin.from('publish_requests').select('kind, lang, version_id, articles(slug)')
    .eq('release_id', release.id).order('id', { ascending: true }), 'request lookup');
  const checks = checksForRequests(requests.map((row) => ({
    kind: row.kind, lang: row.lang, slug: row.articles?.slug, versionId: row.version_id,
  })));
  const result = await verifyRelease({ siteUrl: publicSiteUrl, releaseId: release.id, checks, fetchImpl });

  if (result.state === 'live') {
    await finish(admin, release.id, 'live');
    await cleanup(admin);
    await advanceQueue(admin, env, options);
    return;
  }

  let error = null;
  if (result.state === 'failed') {
    // Every page that is wrong, so one look at the desk is enough.
    error = result.problems.includes('unexpected_release') ? 'unexpected_release' : `live_mismatch:${result.problems.join(', ')}`;
  } else if (releaseTimedOut(release, now)) {
    error = 'build_timeout';
  }
  if (!error) return;
  // finish_release puts desired_live back to the last live release in the same transaction.
  // The site itself may already serve the failed release (or a late build may still land),
  // so one restore build of the last live snapshot follows. Fire-and-forget: its failure is
  // only logged and changes no request. If requests are queued, the release advanceQueue
  // starts next builds on top of it; two hook calls in a row are harmless (each build reads
  // get_build_release when it runs).
  if (await finish(admin, release.id, 'failed', error)) {
    if (!(await triggerBuild(deployHookUrl, fetchImpl))) {
      console.error('[release] restore build after a failed release could not be triggered');
    }
  }
  await advanceQueue(admin, env, options);
}
