// Turkish messages for Supabase sign-in errors. A deactivated member is banned in Auth, so a
// new sign-in fails with `user_banned`: say the membership is inactive, not "check the connection".
export const LOGIN_ERRORS = {
  invalid: 'E-posta ya da şifre hatalı.',
  inactive: 'Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.',
  unconfirmed: 'E-posta adresiniz onaylanmamış. Takım yöneticisiyle görüşün.',
  limited: 'Çok fazla deneme yapıldı. Birkaç dakika bekleyip tekrar deneyin.',
  other: 'Giriş yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
};

export function loginErrorMessage(error) {
  if (!error) return null;
  if (error.code === 'user_banned') return LOGIN_ERRORS.inactive;
  if (error.code === 'email_not_confirmed') return LOGIN_ERRORS.unconfirmed;
  if (error.code === 'over_request_rate_limit' || error.status === 429) return LOGIN_ERRORS.limited;
  if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message || '')) return LOGIN_ERRORS.invalid;
  return LOGIN_ERRORS.other;
}

// Empty fields are named next to the field; the server still decides whether the pair is right.
export function missingFields(email, password) {
  return {
    email: email.trim() ? undefined : 'E-posta adresinizi yazın.',
    password: password ? undefined : 'Şifrenizi yazın.',
  };
}
