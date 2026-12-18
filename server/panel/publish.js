// POST /api/panel/publish (publisher): queue one publish or withdraw request, then move the
// queue. The same idempotencyKey always answers with the request it first created.
import { HttpError, json, readJson } from '../lib/http.js';
import { requireMember } from '../lib/auth.js';
import { adminClient } from '../lib/supabase.js';
import { badRequest, failOn, isUuid } from '../lib/member-input.js';
import { advanceQueue, checkInFlight } from '../lib/release-runner.js';

const KINDS = ['publish', 'withdraw'];
const LANGS = ['tr', 'en'];
const UNIQUE_VIOLATION = '23505';

export function parsePublishInput(body) {
  const { idempotencyKey, kind, articleId, lang, versionId } = body ?? {};
  if (!isUuid(idempotencyKey)) throw badRequest('İstek anahtarı geçersiz.');
  if (!KINDS.includes(kind)) throw badRequest('İstek türü geçersiz.');
  if (!isUuid(articleId)) throw badRequest('Haber kimliği geçersiz.');
  if (!LANGS.includes(lang)) throw badRequest('Dil geçersiz.');
  if (kind === 'publish' && !isUuid(versionId)) throw badRequest('Sürüm kimliği geçersiz.');
  return {
    idempotencyKey: idempotencyKey.toLowerCase(),
    kind,
    articleId: articleId.toLowerCase(),
    lang,
    versionId: kind === 'publish' ? versionId.toLowerCase() : null,
  };
}

const notApproved = () => new HttpError(400, 'version_not_approved', 'Bu sürüm onaylı değil ya da bu habere ait değil.');

async function findRequest(admin, idempotencyKey) {
  const { data, error } = await admin.from('publish_requests').select('id, status')
    .eq('idempotency_key', idempotencyKey).maybeSingle();
  failOn(error);
  return data;
}

async function validate(admin, input) {
  const { data: article, error } = await admin.from('articles').select('id').eq('id', input.articleId).maybeSingle();
  failOn(error);
  if (!article) throw new HttpError(404, 'article_not_found', 'Haber bulunamadı.');
  if (input.kind !== 'publish') return;

  const { data: version, error: versionError } = await admin.from('article_versions')
    .select('id, article_id, lang, status').eq('id', input.versionId).maybeSingle();
  failOn(versionError);
  if (!version || version.status !== 'approved' || version.article_id !== input.articleId || version.lang !== input.lang) {
    throw notApproved();
  }

  if (input.lang === 'en') {
    // EN needs TR live, or a TR publish already on its way.
    const [{ data: trLive, error: liveError }, { data: trQueued, error: queueError }] = await Promise.all([
      admin.from('desired_live').select('version_id').eq('article_id', input.articleId).eq('lang', 'tr')
        .not('version_id', 'is', null).maybeSingle(),
      admin.from('publish_requests').select('id').eq('article_id', input.articleId).eq('lang', 'tr')
        .eq('kind', 'publish').in('status', ['queued', 'building']).limit(1),
    ]);
    failOn(liveError || queueError);
    if (!trLive && !trQueued?.length) {
      throw new HttpError(400, 'tr_required', 'İngilizce sürümden önce Türkçe sürüm yayımlanmalı.');
    }
  }
}

async function moveQueue(admin, env) {
  // A finished or stuck release is settled first, then the queue gets its next release.
  await checkInFlight(admin, env, new Date());
  await advanceQueue(admin, env);
}

export async function POST(request, env) {
  const actor = await requireMember(request, env, { grant: 'publisher' });
  const input = parsePublishInput(await readJson(request));
  const admin = adminClient(env);

  let existing = await findRequest(admin, input.idempotencyKey);
  if (!existing) {
    await validate(admin, input);
    const { data, error } = await admin.from('publish_requests').insert({
      idempotency_key: input.idempotencyKey,
      kind: input.kind,
      article_id: input.articleId,
      lang: input.lang,
      version_id: input.versionId,
      requested_by: actor.userId,
    }).select('id, status').single();

    if (error?.code === UNIQUE_VIOLATION) {
      // A second tap with the same key won the race: answer with its request.
      existing = await findRequest(admin, input.idempotencyKey);
      if (!existing) failOn(error);
    } else {
      failOn(error);
      const audit = await admin.from('audit_log').insert({
        actor: actor.userId,
        action: `${input.kind}.request`,
        // By article, so the desk's version history (publisher, RLS) can read it.
        target_type: 'article',
        target_id: input.articleId,
        details: { requestId: data.id, lang: input.lang, versionId: input.versionId },
      });
      if (audit.error) {
        // No unaudited request may go out.
        await admin.from('publish_requests').update({ status: 'failed', error: 'audit_failed', updated_at: new Date().toISOString() })
          .eq('id', data.id).eq('status', 'queued');
        failOn(audit.error);
      }
      existing = data;
    }
  }

  await moveQueue(admin, env);
  const current = await findRequest(admin, input.idempotencyKey);
  return json({ requestId: existing.id, status: current?.status ?? existing.status }, 202);
}
