// Login screen and the task/meeting forms at 375×812. Local seed admin only (supabase/seed.sql);
// nothing is saved: every scenario stops at validation.
import { test, expect } from '@playwright/test';
import { ADMIN, DEV_PASSWORD, noHorizontalOverflow, signIn } from './helpers.js';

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

// Duyuru ekle at 375×812. Admin seed; the empty submit stops at validation, nothing is saved.
test('admin: new announcement form has sections, audience copy and focuses the text after an empty submit', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/duyurular/yeni/');
  await expect(page.getByRole('heading', { level: 1, name: 'Duyuru ekle' })).toBeVisible();
  for (const name of ['Duyuru metni', 'Kimler görecek?', 'Önem ve görünüm', 'Ne zaman yayında?']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  await expect(page.getByText('Duyuruyu görecekler: tüm takım.')).toBeVisible();
  await expect(page.getByText('seçtiğiniz bitiş gününün sonuna')).toBeVisible();

  await page.getByRole('button', { name: 'Yayınla' }).click();
  await expect(page.locator('#ann-body')).toBeFocused();
  await expect(page.locator('#ann-body')).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/panel\/duyurular\/yeni\/$/);
  await noHorizontalOverflow(page);
});

// Weekly note at 375×812. Read-only: no field is typed into, so nothing is autosaved.
const MEMBER = { email: 'uye@example.test', password: DEV_PASSWORD };
const LEAD = { email: 'lider@example.test', password: DEV_PASSWORD };

async function openWeekly(page, account) {
  await signIn(page, account);
  await page.goto('/panel/haftalik/');
  await expect(page.getByRole('heading', { level: 1, name: 'Haftalık not' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Takım içi notlar' })).toBeVisible();
}

test('weekly note: member sees internal notes and the external text apart, without an excerpt field', async ({ page }) => {
  await openWeekly(page, MEMBER);
  const internal = page.getByRole('group', { name: 'Takım içi notlar' });
  const shared = page.getByRole('group', { name: 'Liderin onayladığı dış metin' });
  await expect(internal.getByLabel('Bu hafta ne yaptık?')).toBeEditable();
  await expect(internal.getByLabel('Sonraki adım')).toBeVisible();
  await expect(internal.getByLabel('Başka ekipten ne bekliyoruz?')).toBeVisible();
  await expect(shared.getByText('Haberde yalnız bu metin kullanılabilir.')).toBeVisible();
  await expect(shared.getByText('Dışarıda paylaşılabilecek kısa metni ekip lideri yazar.')).toBeVisible();
  await expect(shared.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByLabel('Dışarıda paylaşılabilecek kısa metin')).toHaveCount(0);
  const a = await internal.boundingBox();
  const b = await shared.boundingBox();
  expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  await noHorizontalOverflow(page);
});

test('weekly note: a lead sees the excerpt field in the external section only', async ({ page }) => {
  await openWeekly(page, LEAD);
  const internal = page.getByRole('group', { name: 'Takım içi notlar' });
  const shared = page.getByRole('group', { name: 'Liderin onayladığı dış metin' });
  await expect(shared.getByLabel('Dışarıda paylaşılabilecek kısa metin')).toBeEditable();
  await expect(internal.getByLabel('Dışarıda paylaşılabilecek kısa metin')).toHaveCount(0);
  await noHorizontalOverflow(page);
});

test('weekly note: week navigation goes back then forward without overflow', async ({ page }) => {
  await openWeekly(page, MEMBER);
  const label = page.getByRole('group', { name: 'Hafta seçimi' }).getByRole('status');
  const next = page.getByRole('button', { name: 'Sonraki hafta' });
  await expect(label).toContainText('bu hafta');
  await expect(next).toBeDisabled();

  await page.getByRole('button', { name: 'Önceki hafta' }).click();
  await expect(label).not.toContainText('bu hafta');
  await expect(next).toBeEnabled();
  await expect(page.getByText('bu hafta not yok')).toHaveCount(0);
  await noHorizontalOverflow(page);

  await next.click();
  await expect(label).toContainText('bu hafta');
  await expect(next).toBeDisabled();
  await noHorizontalOverflow(page);
});

// Skip link at 375×812: Tab/Enter moves real focus to the screen heading, past the sticky top bar.
test('member: skip link focuses the screen heading, bottom nav keeps current and heading focus', async ({ page }) => {
  await signIn(page, MEMBER);
  await page.goto('/panel/');
  const heading = page.getByRole('heading', { level: 1, name: 'Bugün' });
  await expect(heading).toBeVisible();
  await expect(page.locator('.panel-main')).not.toBeFocused();
  await expect(heading).not.toBeFocused();

  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'İçeriğe geç' });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveAttribute('href', '#main');
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();
  const box = await heading.boundingBox();
  const bar = await page.locator('.panel-topbar').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);

  const nav = page.getByRole('navigation', { name: 'Alt menü' });
  await nav.getByRole('link', { name: 'İşlerim' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/panel\/islerim\/$/);
  await expect(nav.getByRole('link', { name: 'İşlerim' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.panel-main h1')).toBeFocused();
});

// Shell navigation at 320 then 1280 (breakpoint is 900px). Seed member (uye), read-only: only a
// real tab click and a viewport resize; nothing is saved.
test('member: shell shows the bottom nav at 320 and the sidebar at 1280, current route intact, no overflow', async ({ page }) => {
  const overflow = async () => {
    const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(scroll).toBeLessThanOrEqual(inner);
  };
  await page.setViewportSize({ width: 320, height: 700 });
  await signIn(page, MEMBER);
  await page.goto('/panel/');
  const bottom = page.getByRole('navigation', { name: 'Alt menü' });
  const side = page.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(bottom).toBeVisible();
  await expect(side).toHaveCount(0); // display:none is outside the accessibility tree

  for (const name of ['Bugün', 'İşlerim', 'Takvim', 'Diğer']) {
    const box = await bottom.getByRole('link', { name }).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(bottom.getByRole('link', { name: 'Bugün' })).toHaveAttribute('aria-current', 'page');
  await bottom.getByRole('link', { name: 'İşlerim' }).click();
  await expect(page).toHaveURL(/\/panel\/islerim\/$/);
  await expect(bottom.getByRole('link', { name: 'İşlerim' })).toHaveAttribute('aria-current', 'page');
  await overflow();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(side).toBeVisible();
  await expect(bottom).toHaveCount(0);
  await expect(side.getByRole('link', { name: 'İşlerim' })).toHaveAttribute('aria-current', 'page');
  for (const name of ['Bugün', 'Takvim']) await expect(side.getByRole('link', { name })).toBeVisible();
  await expect(page).toHaveURL(/\/panel\/islerim\/$/);
  await overflow();
});

// Haberler → Yeni haber → "Haftalık notlardan" at 375×812. Author seed (yazar); read-only: the
// template radio only switches the view, nothing is typed and "Taslak oluştur" stays disabled.
test('author: weekly-notes template opens its empty selection view without overflow', async ({ page }) => {
  await signIn(page, { email: 'yazar@example.test', password: DEV_PASSWORD });
  await page.goto('/panel/haberler/');
  await expect(page.getByRole('heading', { level: 1, name: 'Haberler' })).toBeVisible();
  await page.getByRole('link', { name: 'Yeni haber' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Yeni haber' })).toBeVisible();

  await page.getByRole('radio', { name: /^Haftalık notlardan/ }).check();
  const form = page.getByRole('form', { name: 'Haftalık notlardan haber' });
  await expect(form).toBeVisible();
  await expect(form.getByRole('group', { name: 'Liderin onayladığı dış metinler' })).toBeVisible();
  await expect(form.getByLabel('Ekip')).toBeVisible();
  await expect(form.getByLabel('Hafta')).toBeVisible();
  await expect(form.getByText('Takım içi alanlar bu listede yoktur.', { exact: false })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Taslak oluştur' })).toBeDisabled();
  await noHorizontalOverflow(page);
});

// Kaynaklar at 375×812. Admin seed; invalid submits stop at validation, nothing is saved.
test('admin: resource form has visible labels and focuses the first invalid field', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/kaynaklar/');
  await expect(page.getByRole('heading', { level: 1, name: 'Kaynaklar' })).toBeVisible();
  await page.getByText('Kaynak ekle', { exact: true }).click();
  const name = page.getByLabel('Ad', { exact: true });
  const url = page.getByLabel('Bağlantı');
  await expect(name).toBeVisible();
  await expect(url).toBeVisible();

  await page.getByRole('button', { name: 'Ekle' }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');

  await name.fill('Deneme');
  await url.fill('http://example.test/x');
  await page.getByRole('button', { name: 'Ekle' }).click();
  await expect(url).toBeFocused();
  await expect(page.getByText('Bağlantı https:// ile başlamalı.')).toBeVisible();
  await noHorizontalOverflow(page);
});
