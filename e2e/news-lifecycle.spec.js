// A news article from draft to the live site and back: review, changes requested, approval,
// one publish request for a double tap, the real build (fetch-release from the local Supabase,
// no RELEASE_FIXTURE) served as the "live site" on 4174, English after Turkish, a failed build
// trigger and its retry, then withdrawal until both addresses answer 404.
// Accounts come from supabase/seed.sql (fake, local only).
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD, LIVE_SITE_URL, fakeDeployHook, signIn, startLiveSite } from './helpers.js';

const AUTHOR = { email: 'yazar@example.test', password: DEV_PASSWORD };
const PUBLISHER = { email: 'yayin@example.test', password: DEV_PASSWORD };
const RELEASE_TIMEOUT = 4 * 60_000; // one real site build plus the 10 s polling
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

async function requestCount(articleId, lang) {
  const { count, error } = await service().from('publish_requests').select('id', { count: 'exact', head: true })
    .eq('article_id', articleId).eq('lang', lang);
  expect(error).toBeNull();
  return count;
}

async function liveStatus(path) {
  const response = await fetch(`${LIVE_SITE_URL}${path}`, { cache: 'no-store' });
  await response.body?.cancel();
  return response.status;
}

async function liveText(path) {
  const response = await fetch(`${LIVE_SITE_URL}${path}`, { cache: 'no-store' });
  return { status: response.status, text: await response.text() };
}

async function waitSaved(page) {
  await expect(page.getByRole('status').filter({ hasText: 'Kaydedildi' })).toBeVisible();
}

let site;
let hook;

test.beforeAll(async () => {
  site = await startLiveSite();
  hook = fakeDeployHook();
  await hook.start();
});

test.afterAll(async () => {
  await hook?.idle();
  await hook?.stop();
  await site?.close();
});

test('draft → review → changes → approve → publish once → EN → withdraw → 404', async ({ page, browser, baseURL }) => {
  test.setTimeout(16 * 60_000);
  const title = `Yaşam döngüsü e2e ${unique()}`;
  const englishTitle = `Lifecycle e2e ${unique()}`;

  // --- Author: a TR draft, filled and sent to review.
  await signIn(page, AUTHOR);
  await page.goto('/panel/haberler/yeni/');
  await page.getByLabel('Teknik yazı').check();
  await page.getByLabel('Başlık').fill(title);
  const slug = await page.getByLabel('Adres').inputValue();
  expect(slug).toMatch(/^yasam-dongusu-e2e-/);
  await page.getByRole('button', { name: 'Haberi oluştur' }).click();
  await expect(page).toHaveURL(/\/panel\/haberler\/[0-9a-f-]{36}\/$/);
  const editorPath = new URL(page.url()).pathname;
  const articleId = editorPath.split('/')[3];
  await page.getByLabel('Özet').fill('Uydurma bir yaşam döngüsü özeti.');
  await page.getByLabel('Paragraf 1').fill('Uydurma bir yaşam döngüsü paragrafı.');
  await page.getByLabel('Yayın tarihi').fill('2026-12-20');
  await waitSaved(page);
  await page.getByRole('button', { name: 'İncelemeye gönder' }).click();
  await expect(page.getByText('Yayın sorumlusunun incelemesini bekliyor.')).toBeVisible();

  // --- Publisher: Bugün card → Yayın masası → İnceleme bekliyor → Düzeltme iste.
  const publisherContext = await browser.newContext({ baseURL, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const desk = await publisherContext.newPage();
  await signIn(desk, PUBLISHER);
  await expect(desk.getByRole('link', { name: /^İnceleme bekleyen \d+ haber$/ })).toBeVisible();
  await desk.getByRole('link', { name: /^İnceleme bekleyen \d+ haber$/ }).click();
  await expect(desk.getByRole('heading', { level: 1, name: 'Yayın masası' })).toBeVisible();
  await desk.getByRole('region', { name: 'İnceleme bekliyor' }).getByRole('link', { name: title }).click();
  await expect(desk.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await desk.getByLabel('Düzeltme notu').fill('Özeti biraz daha açın.');
  await desk.getByRole('button', { name: 'Düzeltme iste' }).click();
  await expect(desk.getByText('Düzeltme istendi').first()).toBeVisible();

  // --- Author fixes it and sends it again.
  await page.reload();
  await expect(page.getByText('Özeti biraz daha açın.')).toBeVisible();
  await page.getByLabel('Özet').fill('Uydurma bir yaşam döngüsü özeti, düzeltilmiş.');
  await waitSaved(page);
  await page.getByRole('button', { name: 'İncelemeye gönder' }).click();
  await expect(page.getByText('Yayın sorumlusunun incelemesini bekliyor.')).toBeVisible();

  // --- Publisher approves and publishes; a double tap inside the dialog is one request.
  await desk.reload();
  await desk.getByRole('button', { name: 'Onayla' }).click();
  await expect(desk.getByText('Onaylandı').first()).toBeVisible();
  const trCard = desk.getByRole('region', { name: 'TR yayın' });
  await trCard.getByRole('button', { name: 'Yayımla', exact: true }).click();
  const confirm = desk.getByRole('dialog', { name: 'Haberi yayımla' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Yayımla', exact: true }).evaluate((button) => { button.click(); button.click(); });
  await expect(confirm).toBeHidden();
  await expect(trCard.getByRole('button', { name: 'Yayımlanıyor…' })).toBeDisabled();
  expect(await requestCount(articleId, 'tr')).toBe(1);

  // Reopening the page picks the request up from publish_requests and keeps polling.
  await desk.reload();
  await expect(trCard.getByRole('button', { name: 'Yayımlanıyor…' })).toBeDisabled();
  await expect(trCard.getByRole('link', { name: 'Yayında · Haberi aç' }))
    .toHaveAttribute('href', `${LIVE_SITE_URL}/gunluk/${slug}/`, { timeout: RELEASE_TIMEOUT });
  const trPage = await liveText(`/gunluk/${slug}/`);
  expect(trPage.status).toBe(200);
  expect(trPage.text).toContain(title);
  expect(await requestCount(articleId, 'tr')).toBe(1);
  await expect(desk.getByRole('region', { name: 'TR sürüm geçmişi' })).toContainText('Yayın istendi');

  // The desk now lists the missing English version.
  await desk.goto('/panel/yayin/');
  await expect(desk.getByRole('region', { name: 'Eksik kontroller' }).getByRole('listitem').filter({ hasText: title }))
    .toContainText('TR yayında, EN yok.');
  await desk.goto(editorPath);

  // --- English: drafted, approved; the build hook is down, so the first try fails.
  await desk.getByRole('tab', { name: /^EN/ }).click();
  await desk.getByRole('button', { name: 'İngilizce taslağı başlat' }).click();
  await desk.getByLabel('Başlık').fill(englishTitle);
  await desk.getByLabel('Özet').fill('A made-up lifecycle summary.');
  await desk.getByRole('button', { name: 'Paragraf ekle' }).click();
  await desk.getByLabel('Paragraf 1').fill('A made-up lifecycle paragraph.');
  await desk.getByLabel('Yayın tarihi').fill('2026-12-20');
  await waitSaved(desk);
  await desk.getByRole('button', { name: 'İncelemeye gönder' }).click();
  await desk.getByRole('button', { name: 'Onayla' }).click();
  const enCard = desk.getByRole('region', { name: 'EN yayın' });
  await expect(enCard.getByRole('button', { name: 'Yayımla', exact: true })).toBeEnabled();

  await hook.stop();
  await enCard.getByRole('button', { name: 'Yayımla', exact: true }).click();
  await desk.getByRole('dialog', { name: 'Haberi yayımla' }).getByRole('button', { name: 'Yayımla', exact: true }).click();
  await expect(enCard.getByRole('button', { name: 'Yayınlanamadı · Tekrar dene' })).toBeVisible();
  await expect(enCard.getByText('Derleme başlatılamadı.')).toBeVisible();

  await hook.start();
  await enCard.getByRole('button', { name: 'Yayınlanamadı · Tekrar dene' }).click();
  await desk.getByRole('dialog', { name: 'Haberi yayımla' }).getByRole('button', { name: 'Yayımla', exact: true }).click();
  await expect(enCard.getByRole('button', { name: 'Yayımlanıyor…' })).toBeDisabled();
  await expect(enCard.getByRole('link', { name: 'Yayında · Haberi aç' }))
    .toHaveAttribute('href', `${LIVE_SITE_URL}/en/journal/${slug}/`, { timeout: RELEASE_TIMEOUT });
  expect(await requestCount(articleId, 'en')).toBe(2); // Tekrar dene sends a new request
  const enPage = await liveText(`/en/journal/${slug}/`);
  expect(enPage.status).toBe(200);
  expect(enPage.text).toContain(englishTitle);

  // EN withdrawal would take only the English page; cancelled here.
  await enCard.getByRole('button', { name: 'Yayından kaldır' }).click();
  const enWithdraw = desk.getByRole('dialog', { name: 'Yayından kaldır' });
  await expect(enWithdraw).toContainText('Yalnız İngilizce sayfa kalkar.');
  await enWithdraw.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(enWithdraw).toBeHidden();

  // --- Withdrawing TR takes both pages down.
  await desk.getByRole('tab', { name: /^TR/ }).click();
  await trCard.getByRole('button', { name: 'Yayından kaldır' }).click();
  const trWithdraw = desk.getByRole('dialog', { name: 'Yayından kaldır' });
  await expect(trWithdraw).toContainText('Türkçe ve İngilizce sayfa birlikte kalkar.');
  await trWithdraw.getByRole('button', { name: 'Yayından kaldır' }).click();
  await expect(trCard.getByRole('button', { name: 'Yayından kaldırılıyor…' })).toBeDisabled();
  await expect(trCard.getByText('Yayından kaldırıldı.')).toBeVisible({ timeout: RELEASE_TIMEOUT });
  expect(await liveStatus(`/gunluk/${slug}/`)).toBe(404);
  expect(await liveStatus(`/en/journal/${slug}/`)).toBe(404);

  await desk.goto('/panel/yayin/');
  await expect(desk.getByRole('region', { name: 'Son yayınlar' }).getByRole('listitem').filter({ hasText: title }).first())
    .toContainText('Kaldırıldı');
  await publisherContext.close();
});
