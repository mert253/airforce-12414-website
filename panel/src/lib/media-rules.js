// What the media screen shows and allows. The database enforces the same rules again
// (media_assets update policy and app.guard_media_update()); this only shapes the screen.
export const VISIBILITY_LABELS = {
  team: 'Yalnız ekip',
  review: 'Yayın kontrolünde',
  approved_external: 'Dış yayına onaylı',
};

export const CONSENT_REASON = 'Dış yayın onayını medya sorumlusu, mentor veya kaptan verir.';
export const LIVE_WARNING = 'Bu görsel yayındaki bir haberde. Haberi görselsiz yeniden yayımlayın ya da yayından kaldırın.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };

export function draftPath(uid, fileId, mime) {
  const extension = EXTENSIONS[mime];
  if (!extension) throw new Error('invalid_mime');
  if (!UUID.test(uid) || !UUID.test(fileId)) throw new Error('invalid_path');
  return `drafts/${uid}/${fileId}.${extension}`;
}

export const canApproveExternal = (grants) => ['media', 'mentor', 'pm'].some((grant) => grants.includes(grant));

// Moving to or from approved_external needs a consent role; team <-> review does not.
export function visibilityOptions(grants, current) {
  const approver = canApproveExternal(grants);
  return Object.entries(VISIBILITY_LABELS).map(([value, label]) => {
    const crossesConsent = value !== current && (value === 'approved_external' || current === 'approved_external');
    const disabled = crossesConsent && !approver;
    return { value, label, disabled, reason: disabled ? CONSENT_REASON : null };
  });
}

export const liveUsages = (usage, assetId) => usage.filter((row) => row.asset_id === assetId && row.is_live);

export const needsLiveWarning = (from, to, usage) =>
  from === 'approved_external' && to !== 'approved_external' && usage.some((row) => row.is_live);

const ERRORS = {
  consent_role_required: CONSENT_REASON,
  consent_ref_required: 'Dış yayın onayı için okul onay kaydının referansını yazın.',
  media_immutable: 'Bu alan değiştirilemez.',
};

export function mediaErrorMessage(error) {
  if (error?.code === 'P0001' && ERRORS[error.message]) return ERRORS[error.message];
  if (error?.code === '42501') return 'Bu işlem için yetkiniz yok.';
  return 'Kaydedilemedi. Biraz sonra tekrar deneyin.';
}
