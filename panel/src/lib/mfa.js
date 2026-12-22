// Two-step sign-in rules shared by the session and its screens. No Supabase import: unit-tested.
export const MFA_ERRORS = {
  format: 'Uygulamadaki 6 haneli kodu yazın.',
  invalid: 'Kod hatalı ya da süresi geçmiş. Uygulamada görünen yeni kodu yazın.',
  tooMany: 'Çok fazla deneme yapıldı. Bir dakika bekleyip tekrar deneyin.',
  other: 'Doğrulama yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
};

// Apps show the code as "123 456"; returns the six digits, or null.
export function parseCode(value) {
  const code = String(value ?? '').replace(/\s/g, '');
  return /^[0-9]{6}$/.test(code) ? code : null;
}

export function mfaErrorMessage(error) {
  if (!error) return null;
  if (error.code === 'mfa_verification_failed') return MFA_ERRORS.invalid;
  if (error.code === 'over_request_rate_limit' || error.status === 429) return MFA_ERRORS.tooMany;
  return MFA_ERRORS.other;
}

// The factor changed under this screen (set up or removed elsewhere): read the session again.
export const factorIsStale = (error) => ['insufficient_aal', 'mfa_factor_not_found'].includes(error?.code);

// `factors` is auth.mfa.listFactors() data; its `totp` list holds verified factors only.
export function mfaState(factors) {
  const factor = factors?.totp?.[0];
  return factor
    ? { status: 'mfa_code', profile: null, factorId: factor.id }
    : { status: 'mfa_setup', profile: null };
}

// supabase-js puts the raw SVG into the data URL; "#" and "%" in it would cut the image short.
export function qrImage(qrCode) {
  const svg = String(qrCode).slice(String(qrCode).indexOf(',') + 1);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// "ABCD EFGH …" is easier to type by hand; apps ignore the spaces.
export const groupSecret = (secret) => String(secret).replace(/(.{4})(?=.)/g, '$1 ');
