// Login screen and the task/meeting forms at 375×812. Local seed admin only (supabase/seed.sql);
// nothing is saved: every scenario stops at validation.
import { test, expect } from '@playwright/test';
import { ADMIN, noHorizontalOverflow, signIn } from './helpers.js';

test.use({ viewport: { width: 375, height: 812 } });

test('login: missing fields focus the first invalid field, the toggle only reveals', async ({ page }) => {
  await page.goto('/panel/giris/');
  const email = page.getByLabel('E-posta');
  const password = page.getByLabel('Şifre', { exact: true });
  await expect(page.getByRole('heading', { level: 1, name: 'Üye girişi' })).toBeVisible();

  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/panel\/giris\/$/);

  await email.fill(ADMIN.email);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(password).toBeFocused();

  await password.fill('gizli-deneme');
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Şifreyi göster' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Şifreyi gizle' })).toBeVisible();
  await page.getByRole('button', { name: 'Şifreyi gizle' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await expect(page).toHaveURL(/\/panel\/giris\/$/);
  await noHorizontalOverflow(page);
});

test('admin: new meeting form has sections, focuses the title and suggests an end', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/takvim/yeni/');
  await expect(page.getByRole('heading', { level: 1, name: 'Toplantı ekle' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Ne zaman, nerede?' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Kimler davetli?' })).toBeVisible();

  await page.getByLabel('Başlangıç').fill('10:00');
  await expect(page.getByLabel('Bitiş')).toHaveValue('11:00');

  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByLabel('Başlık')).toBeFocused();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await noHorizontalOverflow(page);
});

test('admin: new task form has sections and focuses the title after an empty save', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/islerim/yeni/');
  for (const name of ['İş ve ekip', 'Ne zaman biter?', 'Bekleme ve bağımlılık']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByLabel('Başlık')).toBeFocused();
  await noHorizontalOverflow(page);
});
