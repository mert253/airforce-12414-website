// POST /api/panel/media-withdrawn { assetId } (publisher | media | mentor | pm): a photo lost its
// approval for publication while an article on the site still shows it. Its public copy is deleted
// and the site is built again: the build leaves out a cover whose copy is gone (fetch-release).
import { HttpError, json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { serverEnv } from '../lib/env.js';
import { badRequest, failOn, isUuid } from '../lib/member-input.js';
import { cleanupPublicMedia } from '../lib/public-media.js';
import { triggerBuild } from '../lib/release-runner.js';

const ROLES = ['publisher', 'media', 'mentor', 'pm'];

export async function POST(request, env, deps = {}) {
  const actor = await (deps.requireMember || requireMember)(request, env);
  if (!ROLES.some((grant) => actor.grants.has(grant))) throw new HttpError(403, 'forbidden', 'Bu işlem için yetkiniz yok.');
  const { assetId } = await readJson(request);
  if (!isUuid(assetId)) throw badRequest('Görsel kimliği geçersiz.');
  const admin = deps.admin || adminClient(env);

  const { data: asset, error } = await admin.from('media_assets').select('id, visibility').eq('id', assetId).maybeSingle();
  failOn(error);
  if (!asset) throw new HttpError(404, 'media_not_found', 'Görsel bulunamadı.');
  if (asset.visibility === 'approved_external') throw new HttpError(409, 'still_approved', 'Bu görsel dış yayına onaylı.');

  await (deps.cleanup || cleanupPublicMedia)(admin);
  if (!(await triggerBuild(serverEnv(env).deployHookUrl, deps.fetchImpl || fetch))) {
    throw new HttpError(502, 'deploy_hook_failed', 'Site yeniden derlenemedi. Haberi editörden yayından kaldırın.');
  }
  return json({ assetId, rebuilding: true }, 202);
}
