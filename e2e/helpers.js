// Shared steps for the panel e2e tests. Accounts come from supabase/seed.sql (fake, local only).
import { expect } from '@playwright/test';

export const DEV_PASSWORD = 'panel-dev-sifre';
export const ADMIN = { email: 'admin@example.test', password: DEV_PASSWORD };
export const NEW_PASSWORD = 'yeni-uye-sifresi-1';

export function uniqueEmail(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
}

export async function signIn(page, { email, password }) {
  await page.goto('/panel/giris/');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bugün' })).toBeVisible();
}

// Admin opens Üyeler and creates an invitation; returns the one-time link.
export async function createInvite(page, { email, displayName, subteams = [], grants = [] }) {
  await page.goto('/panel/uyeler/');
  await expect(page.getByRole('heading', { level: 1, name: 'Üyeler' })).toBeVisible();
  const form = page.getByRole('form', { name: 'Davet aç' });
  await form.getByLabel('E-posta').fill(email);
  await form.getByLabel('Ad soyad').fill(displayName);
  for (const name of subteams) await form.getByLabel(name, { exact: true }).check();
  for (const name of grants) await form.getByLabel(name, { exact: true }).check();
  await form.getByRole('button', { name: 'Davet bağlantısı oluştur' }).click();
  const link = page.getByLabel('Davet bağlantısı');
  await expect(link).toHaveValue(/\/panel\/davet\/\?t=/);
  await expect(page.getByText('Bu bağlantı yalnız şimdi görünür.')).toBeVisible();
  return link.inputValue();
}

// The invitee opens the link in their own browser, sets a password and lands on Bugün.
export async function acceptInvite(page, link, { email, password = NEW_PASSWORD }) {
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1, name: 'Daveti kabul et' })).toBeVisible();
  await expect(page).toHaveURL(/\/panel\/davet\/$/); // the token is removed from the address at once
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByLabel('Şifre (tekrar)').fill(password);
  await page.getByRole('button', { name: 'Daveti kabul et' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bugün' })).toBeVisible();
}

export async function noHorizontalOverflow(page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
}
