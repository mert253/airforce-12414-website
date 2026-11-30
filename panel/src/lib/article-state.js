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
  cover_not_approved: COVER_NOT_APPROVED,
  invalid_transition: 'Bu sürümün durumu değişmiş. Sayfayı yenileyin.',
  version_immutable: 'Bu sürüm artık düzenlenemez.',
  slug_locked: 'Yayındaki haberin adresi değiştirilemez.',
};

export const SLUG_TAKEN = 'Bu adres başka bir haberde kullanılıyor.';

export function newsErrorMessage(error) {
  if (error?.code === '23505') return SLUG_TAKEN;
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
