// News desk: list, new article from a template, autosave, conflicts, translation filter.
// Accounts and the two seed articles come from supabase/seed.sql (fake, local only).
import { test, expect } from '@playwright/test';
import { DEV_PASSWORD, signIn } from './helpers.js';

const AUTHOR = { email: 'yazar@example.test', password: DEV_PASSWORD };
const MEMBER = { email: 'uye@example.test', password: DEV_PASSWORD };

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function createArticle(page, title) {
  await page.goto('/panel/haberler/');
  await expect(page.getByRole('heading', { level: 1, name: 'Haberler' })).toBeVisible();
  await page.getByRole('link', { name: 'Yeni haber' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Yeni haber' })).toBeVisible();
  await page.getByLabel('Teknik yazı').check();
  await page.getByLabel('Başlık').fill(title);
  await expect(page.getByLabel('Adres')).toHaveValue(/^deneme-e2e-/);
  await page.getByRole('button', { name: 'Haberi oluştur' }).click();
  await expect(page).toHaveURL(/\/panel\/haberler\/[0-9a-f-]{36}\/$/);
  await expect(page.getByLabel('Başlık')).toHaveValue(title);
}

test('author: Haberler → Yeni → template + title → editor; autosave survives a reload', async ({ page }) => {
  const title = `Deneme e2e ${unique()}`;
  await signIn(page, AUTHOR);
  await page.getByRole('navigation', { name: 'Panel menüsü' }).getByRole('link', { name: 'Haberler' }).click();
  await createArticle(page, title);

  // The template's prompts are the first paragraphs.
  await expect(page.getByLabel('Paragraf 1')).toHaveValue(/Hangi sorunu çözmeye çalıştık/);

  await page.getByLabel('Özet').fill('Uydurma bir e2e özeti.');
  await page.getByLabel('Paragraf 1').fill('Uydurma bir e2e paragrafı.');
  await page.getByLabel('Yayın tarihi').fill('2026-12-20');
  await expect(page.getByRole('status').filter({ hasText: 'Kaydedildi' })).toBeVisible();

  // TR → EN → TR keeps the saved text, and the next save is not a false conflict.
  await page.getByRole('tab', { name: /^EN/ }).click();
  await expect(page.getByText('Bu haberin İngilizce sürümü henüz yok.')).toBeVisible();
  await page.getByRole('tab', { name: /^TR/ }).click();
  await expect(page.getByLabel('Özet')).toHaveValue('Uydurma bir e2e özeti.');
  await page.getByLabel('Özet').fill('Uydurma bir e2e özeti, ikinci kez.');
  await expect(page.getByRole('status').filter({ hasText: 'Kaydedildi' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel('Başlık')).toHaveValue(title);
  await expect(page.getByLabel('Özet')).toHaveValue('Uydurma bir e2e özeti, ikinci kez.');
  await expect(page.getByLabel('Paragraf 1')).toHaveValue('Uydurma bir e2e paragrafı.');
  await expect(page.getByLabel('Yayın tarihi')).toHaveValue('2026-12-20');

  // The preview frame draws the article with the site renderer.
  const preview = page.frameLocator('iframe[title="TR önizleme"]');
  await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('button', { name: 'Telefon (375)' }).click();
  await expect(page.locator('iframe[title="TR önizleme"]')).toHaveAttribute('width', '375');
});

test('two pages on the same draft: the second save shows the conflict', async ({ page, context }) => {
  const title = `Deneme e2e ${unique()}`;
  await signIn(page, AUTHOR);
  await createArticle(page, title);
  const editor = page.url();

  const second = await context.newPage();
  await second.goto(editor);
  await expect(second.getByLabel('Başlık')).toHaveValue(title);

  await page.getByLabel('Özet').fill('İlk sekmeden özet.');
  await expect(page.getByRole('status').filter({ hasText: 'Kaydedildi' })).toBeVisible();

  await second.getByLabel('Özet').fill('İkinci sekmeden özet.');
  await expect(second.getByRole('alert')).toContainText('Bu taslak başka bir yerde değişti. Metniniz kaybolmadı.');
  await expect(second.getByRole('button', { name: 'Son sürümü aç' })).toBeVisible();
  await expect(second.getByRole('button', { name: 'Benim metnimi kopyala' })).toBeVisible();
  await expect(second.getByLabel('Özet')).toHaveValue('İkinci sekmeden özet.');

  await second.getByRole('button', { name: 'Son sürümü aç' }).click();
  await expect(second.getByLabel('Özet')).toHaveValue('İlk sekmeden özet.');
  await second.close();
});

test('"Çevirisi eksik" shows the approved TR article without an English version', async ({ page }) => {
  await signIn(page, AUTHOR);
  await page.goto('/panel/haberler/');
  await page.getByLabel('Çevirisi eksik').check();
  const list = page.getByRole('list', { name: 'Haber listesi' });
  const row = list.getByRole('listitem').filter({ hasText: 'Deneme onaylı haber' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('TR: onaylı');
  await expect(row).toContainText('EN: yok');
  await expect(list.getByRole('listitem').filter({ hasText: 'Deneme taslak haber' })).toHaveCount(0);

  // The filter is remembered.
  await page.reload();
  await expect(page.getByLabel('Çevirisi eksik')).toBeChecked();
  await page.getByLabel('Çevirisi eksik').uncheck();
});

test('a member without author or publisher has no Haberler menu item', async ({ page }) => {
  await signIn(page, MEMBER);
  const menu = page.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(menu.getByRole('link', { name: 'Bugün' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Haberler' })).toHaveCount(0);
});

test('author: paragraphs move with their text, and the library picks a stored photo as cover', async ({ page }) => {
  await signIn(page, AUTHOR);
  await createArticle(page, `Deneme e2e ${unique()}`);
  await page.getByLabel('Paragraf 1').fill('Birinci');
  await page.getByLabel('Paragraf 2').fill('İkinci');
  await page.getByRole('button', { name: '1. paragrafı aşağı taşı' }).click();
  await expect(page.getByLabel('Paragraf 1')).toHaveValue('İkinci');
  await expect(page.getByLabel('Paragraf 2')).toHaveValue('Birinci');
  await page.getByRole('button', { name: '1. paragrafı sil' }).click();
  await expect(page.getByLabel('Paragraf 1')).toHaveValue('Birinci');

  await page.getByLabel('Kapak görseli yükle').setInputFiles('public/assets/pegasus-480.webp');
  await expect(page.getByLabel('Kapak alternatif metni')).toBeVisible();
  await page.getByRole('button', { name: 'Kapağı kaldır' }).click();
  await page.getByRole('button', { name: 'Kayıtlı görsellerden seç' }).click();
  const photo = page.getByRole('list', { name: 'Kayıtlı görseller' }).getByRole('button').first();
  await expect.poll(() => photo.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await photo.click();
  await expect(photo).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Kapak alternatif metni')).toBeVisible();
});
