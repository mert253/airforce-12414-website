import test from 'node:test';
import assert from 'node:assert/strict';
import { LOGIN_ERRORS, loginErrorMessage } from './auth-errors.js';

test('loginErrorMessage maps Supabase sign-in errors to Turkish messages', () => {
  assert.equal(loginErrorMessage(null), null);
  assert.equal(loginErrorMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' }), 'E-posta ya da şifre hatalı.');
  assert.equal(loginErrorMessage({ message: 'Invalid login credentials' }), 'E-posta ya da şifre hatalı.');
  assert.equal(loginErrorMessage({ code: 'user_banned', message: 'User is banned' }), 'Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.');
  assert.equal(loginErrorMessage({ code: 'unexpected_failure', message: 'boom' }), 'Giriş yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
  assert.equal(LOGIN_ERRORS.inactive, 'Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.');
});
