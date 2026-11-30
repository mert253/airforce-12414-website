// Turkish messages for Supabase sign-in errors. A deactivated member is banned in Auth, so a
// new sign-in fails with `user_banned`: say the membership is inactive, not "check the connection".
export const LOGIN_ERRORS = {
  invalid: 'E-posta ya da şifre hatalı.',
  inactive: 'Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.',
  other: 'Giriş yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
};

export function loginErrorMessage(error) {
  if (!error) return null;
  if (error.code === 'user_banned') return LOGIN_ERRORS.inactive;
  if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message || '')) return LOGIN_ERRORS.invalid;
  return LOGIN_ERRORS.other;
}
