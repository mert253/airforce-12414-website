// What the news screens show about an article and its versions. The database enforces the
// same rules again (app.version_is_complete, app.check_transition); this only shapes the screen.
// Any whitespace is empty, the same character set as app.is_blank() in
// 20261208000400_version_complete_whitespace.sql (JavaScript's trim set, written out).
const BLANK = /^[ \t\n\v\f\r\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/;
export const isBlank = (value) => value == null || BLANK.test(String(value));
const blank = isBlank;

// Same order and rule as app.version_is_complete() (20261208000400_version_complete_whitespace.sql).
export function missingFields(version) {
  const missing = [];
  if (blank(version.title)) missing.push('title');
  if (blank(version.summary)) missing.push('summary');
  if (!(version.paragraphs || []).some((paragraph) => !blank(paragraph))) missing.push('paragraphs');
  if (!version.publish_date) missing.push('publish_date');
  if (version.cover_asset_id && blank(version.cover_alt)) missing.push('cover_alt');
  return missing;
}

export const FIELD_LABELS = {
  title: 'Başlık',
  summary: 'Özet',
  paragraphs: 'Paragraf',
  publish_date: 'Yayın tarihi',
  cover_alt: 'Kapak alternatif metni',
};

const STATUS_LABELS = {
  draft: 'Taslak',
  in_review: 'İncelemede',
  changes_requested: 'Düzeltme istendi',
  approved: 'Onaylandı',
  superseded: 'Eski sürüm',
};

export const statusLabel = (status) => STATUS_LABELS[status] || status;

export const OPEN_STATUSES = ['draft', 'in_review', 'changes_requested'];
export const openVersion = (versions) => versions.find((version) => OPEN_STATUSES.includes(version.status)) || null;

// The version a screen shows for one language (versions newest first): the open one, else the
// live one, else the newest approved, else the newest.
export function shownVersion(versions, liveId) {
  return openVersion(versions)
    || versions.find((version) => version.id === liveId)
    || versions.find((version) => version.status === 'approved')
    || versions[0] || null;
}

function stateOf(versions, liveId) {
  const open = openVersion(versions);
  if (liveId) return open ? 'yayında, yeni taslak var' : 'yayında';
  if (open) return open.status === 'in_review' ? 'incelemede' : 'taslak';
  if (versions.some((version) => version.status === 'approved')) return 'onaylı';
  return 'yok';
}

// { tr, en }: each language's versions; live: { tr, en } = the version id in desired_live (or null).
export function languageState({ tr = [], en = [], live = {} }) {
  return { tr: stateOf(tr, live?.tr), en: stateOf(en, live?.en) };
}

export const LANGUAGE_TONES = {
  yok: 'off',
  taslak: 'neutral',
  incelemede: 'warn',
  onaylı: 'ok',
  yayında: 'ok',
  'yayında, yeni taslak var': 'warn',
};

// "Çevirisi eksik": TR approved or live, EN missing or only a draft.
export const needsTranslation = (state) =>
  ['onaylı', 'yayında', 'yayında, yeni taslak var'].includes(state.tr) && ['yok', 'taslak'].includes(state.en);

export const COVER_NOT_APPROVED = 'Bu görsel dış yayına onaylı değil; onaylanmadan yayımlanamaz.';

// Why "Onayla" is disabled: missing fields, or a cover that is not approved for publication.
export function approveBlockers(version, cover) {
  const reasons = [];
  const missing = missingFields(version);
  if (missing.length) reasons.push(`Eksik alanlar: ${missing.map((field) => FIELD_LABELS[field]).join(', ')}.`);
  if (version.cover_asset_id && cover?.visibility !== 'approved_external') reasons.push(COVER_NOT_APPROVED);
  return reasons;
}

// A version in the shape of a siteConfig.news record, for renderContent('article', item, lang).
export function previewItem(article, version, cover) {
  return {
    slug: article.slug,
    category: article.category,
    title: version.title,
    summary: version.summary,
    date: version.publish_date || '',
    paragraphs: (version.paragraphs || []).filter((paragraph) => !blank(paragraph)),
    url: version.source_url || '',
    image: cover?.url || '',
    imageAlt: version.cover_alt || '',
    imageWidth: cover?.width,
    imageHeight: cover?.height,
  };
}

const ERRORS = {
  missing_fields: 'Eksik alanları doldurun.',
  review_note_required: 'Düzeltme isterken bir not yazın.',
  review_note_locked: 'Düzeltme notu değiştirilemez.',
  cover_not_approved: COVER_NOT_APPROVED,
  invalid_transition: 'Bu sürümün durumu değişmiş. Sayfayı yenileyin.',
  version_immutable: 'Bu sürüm artık düzenlenemez.',
  category_locked: 'Yayındaki haberin kategorisini yalnız yayın sorumlusu değiştirebilir.',
  slug_locked: 'Yayındaki haberin adresi değiştirilemez.',
};

export const SLUG_TAKEN = 'Bu adres başka bir haberde kullanılıyor.';

export function newsErrorMessage(error) {
  if (error?.code === '23505' && /articles_slug_key/.test(`${error.message || ''} ${error.details || ''}`)) return SLUG_TAKEN;
  if (error?.code === 'P0001' && ERRORS[error.message]) return ERRORS[error.message];
  if (error?.code === '42501') return 'Bu işlem için yetkiniz yok.';
  return 'İşlem tamamlanamadı. Biraz sonra tekrar deneyin.';
}

// One list row per article, from the three tables the list reads.
export function buildNewsRows(articles, versions, live) {
  return articles.map((article) => {
    const mine = versions.filter((version) => version.article_id === article.id)
      .sort((a, b) => b.number - a.number);
    const byLang = { tr: mine.filter((v) => v.lang === 'tr'), en: mine.filter((v) => v.lang === 'en') };
    const liveIds = {
      tr: live.find((row) => row.article_id === article.id && row.lang === 'tr')?.version_id || null,
      en: live.find((row) => row.article_id === article.id && row.lang === 'en')?.version_id || null,
    };
    const title = byLang.tr.find((v) => v.title.trim())?.title || byLang.en.find((v) => v.title.trim())?.title || article.slug;
    const updated = mine.map((v) => v.updated_at).sort().at(-1) || article.created_at;
    return {
      id: article.id,
      slug: article.slug,
      category: article.category,
      title,
      updatedAt: updated,
      authors: [...new Set([article.created_by, ...mine.map((v) => v.author_id)].filter(Boolean))],
      statuses: { tr: byLang.tr.map((v) => v.status), en: byLang.en.map((v) => v.status) },
      state: languageState({ tr: byLang.tr, en: byLang.en, live: liveIds }),
    };
  }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export const EMPTY_FILTERS = { status: '', lang: '', author: '', category: '', missingTranslation: false };

export function filterNewsRows(rows, filters) {
  const f = { ...EMPTY_FILTERS, ...filters };
  const langs = f.lang ? [f.lang] : ['tr', 'en'];
  return rows.filter((row) => {
    if (f.category && row.category !== f.category) return false;
    if (f.author && !row.authors.includes(f.author)) return false;
    if (f.missingTranslation && !needsTranslation(row.state)) return false;
    if (f.status === 'live') return langs.some((lang) => row.state[lang].startsWith('yayında'));
    if (f.status) return langs.some((lang) => row.statuses[lang].includes(f.status));
    if (f.lang) return row.state[f.lang] !== 'yok';
    return true;
  });
}

// ---------------------------------------------------------------------------
// Publishing (Yayın masası and the editor's publish card)
// ---------------------------------------------------------------------------
export const PENDING_REQUEST = ['queued', 'building'];
export const TR_FIRST = 'Önce Türkçe sürüm yayımlanmalı.';
const isPending = (request) => Boolean(request) && PENDING_REQUEST.includes(request.status);

// request: { status, error, liveUrl } from /api/panel/publish-status, or null for none.
export function publishButtonState(request) {
  if (!request) return { label: 'Yayımla', disabled: false };
  if (isPending(request)) return { label: 'Yayımlanıyor…', disabled: true };
  if (request.status === 'live') return { label: 'Yayında · Haberi aç', disabled: false, href: request.liveUrl };
  return { label: 'Yayınlanamadı · Tekrar dene', disabled: false };
}

export const withdrawConfirmText = (lang) =>
  (lang === 'tr' ? 'Türkçe ve İngilizce sayfa birlikte kalkar.' : 'Yalnız İngilizce sayfa kalkar.');

// What one language's publish card shows. versions: that language, newest first; live: { tr, en }
// version ids from desired_live; request: the latest publish_requests row for this article and
// language, merged with its publish-status answer ({ message, liveUrl }).
export function publishControls({ lang, versions, live = {}, request }) {
  const candidate = versions.find((version) => version.status === 'approved') || null;
  const liveId = live?.[lang] || null;
  const pending = isPending(request);
  const failedMessage = request?.status === 'failed' ? (request.message || 'Yayın tamamlanamadı.') : null;

  let publish = null;
  if (candidate) {
    const own = request?.kind === 'publish' && request.version_id === candidate.id ? request : null;
    const isLive = liveId === candidate.id;
    if (own && !(own.status === 'live' && !isLive)) publish = publishButtonState(own);
    else if (isLive) publish = null; // live already, with no request to describe it
    else if (pending) publish = { label: 'Yayımla', disabled: true };
    else if (lang === 'en' && !live?.tr) publish = { label: 'Yayımla', disabled: true, hint: TR_FIRST };
    else publish = publishButtonState(null);
  }

  let withdraw = null;
  let note = null;
  if (request?.kind === 'withdraw' && pending) withdraw = { label: 'Yayından kaldırılıyor…', disabled: true };
  else if (liveId) withdraw = { label: 'Yayından kaldır', disabled: pending };
  if (request?.kind === 'withdraw' && request.status === 'live' && !liveId) note = 'Yayından kaldırıldı.';

  return { candidate, publish, withdraw, note, message: failedMessage };
}

const REQUEST_LABELS = { queued: 'Sırada', building: 'Derleniyor', failed: 'Başarısız' };
export const requestStatusLabel = (kind, status) =>
  (status === 'live' ? (kind === 'withdraw' ? 'Kaldırıldı' : 'Yayında') : REQUEST_LABELS[status] || status);
export const REQUEST_TONES = { queued: 'neutral', building: 'warn', live: 'ok', failed: 'off' };
export const requestKindLabel = (kind) => (kind === 'withdraw' ? 'Yayından kaldırma' : 'Yayın');

export const pendingReviewCount = (versions) =>
  new Set(versions.filter((version) => version.status === 'in_review').map((version) => version.article_id)).size;

const LANG_CODES = { tr: 'TR', en: 'EN' };

// The three desk queues. versions: every version (any order); live: desired_live rows;
// covers: { assetId: visibility }; requests: the newest publish requests, newest first.
export function deskQueues({ articles, versions, live, covers = {}, requests = [] }) {
  const byArticle = new Map(articles.map((article) => [article.id, { article, tr: [], en: [] }]));
  for (const version of [...versions].sort((a, b) => b.number - a.number)) byArticle.get(version.article_id)?.[version.lang].push(version);
  const liveId = (articleId, lang) => live.find((row) => row.article_id === articleId && row.lang === lang)?.version_id || null;
  const titleOf = (entry) => entry.tr.find((v) => !blank(v.title))?.title || entry.en.find((v) => !blank(v.title))?.title || entry.article.slug;
  const liveOf = (articleId) => ({ tr: Boolean(liveId(articleId, 'tr')), en: Boolean(liveId(articleId, 'en')) });

  const review = versions.filter((version) => version.status === 'in_review' && byArticle.has(version.article_id))
    .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
    .map((version) => ({
      articleId: version.article_id, versionId: version.id, lang: version.lang,
      title: blank(version.title) ? titleOf(byArticle.get(version.article_id)) : version.title,
      authorId: version.author_id, updatedAt: version.updated_at, live: liveOf(version.article_id),
    }));

  const checks = [];
  for (const entry of byArticle.values()) {
    const { id } = entry.article;
    const problems = [];
    if (liveId(id, 'tr') && !liveId(id, 'en')) problems.push('TR yayında, EN yok.');
    for (const lang of ['tr', 'en']) {
      const versions = entry[lang].filter((item) => !['draft', 'changes_requested'].includes(item.status));
      const version = shownVersion(versions, liveId(id, lang));
      // A draft is still being written; the review itself lists what it lacks.
      const settled = version && (['in_review', 'approved'].includes(version.status) || version.id === liveId(id, lang));
      if (!settled || !version.cover_asset_id) continue;
      if (covers[version.cover_asset_id] !== 'approved_external') problems.push(`${LANG_CODES[lang]} kapak fotoğrafı dış yayına onaylı değil.`);
      if (blank(version.cover_alt)) problems.push(`${LANG_CODES[lang]} kapak alternatif metni eksik.`);
    }
    if (problems.length) checks.push({ articleId: id, slug: entry.article.slug, title: titleOf(entry), problems, live: liveOf(id) });
  }

  const recent = requests.map((request) => {
    const entry = byArticle.get(request.article_id);
    return {
      id: request.id, kind: request.kind, lang: request.lang, status: request.status, error: request.error,
      articleId: request.article_id, title: entry ? titleOf(entry) : '', createdAt: request.created_at,
      statusLabel: requestStatusLabel(request.kind, request.status), live: liveOf(request.article_id),
    };
  });

  return { review, checks, recent };
}
