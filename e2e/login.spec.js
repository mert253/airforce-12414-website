import { test, expect } from '@playwright/test';
import { ADMIN, NEW_PASSWORD, addMember, noHorizontalOverflow, signIn, uniqueEmail } from './helpers.js';

test('a signed-out visitor is sent to the login screen', async ({ page }) => {
  await page.goto('/panel/uyeler/');
  await expect(page).toHaveURL(/\/panel\/giris\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Üye girişi' })).toBeVisible();
});

test('a wrong password shows the credentials error', async ({ page }) => {
  await page.goto('/panel/giris/');
  await page.getByLabel('E-posta').fill(ADMIN.email);
  await page.getByLabel('Şifre', { exact: true }).fill('yanlis-sifre-123');
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.getByRole('alert')).toHaveText('E-posta ya da şifre hatalı.');
});

test('admin adds a member → member signs in → admin sets a new password', async ({ page, browser }) => {
  const email = uniqueEmail('uye');
  await signIn(page, ADMIN);
  await addMember(page, { email, displayName: 'Deneme Üye', subteams: ['Elektrik'], grants: ['Yazar'] });
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row).toContainText('Etkin');

  const other = await browser.newContext();
  const memberPage = await other.newPage();
  await signIn(memberPage, { email, password: NEW_PASSWORD });
  // Desktop: the "Diğer" items sit in the left menu; an author sees Haberler but not Üyeler.
  const menu = memberPage.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(menu.getByRole('link', { name: 'Haberler' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Üyeler' })).toHaveCount(0);
  await other.close();

  const changed = 'degisen-sifre-123';
  await row.getByRole('button', { name: 'Şifre belirle' }).click();
  await row.getByLabel('Yeni şifre', { exact: true }).fill(changed);
  await row.getByLabel('Yeni şifre (tekrar)').fill(changed);
  await row.getByRole('button', { name: 'Şifreyi kaydet' }).click();
  await expect(row.getByRole('status')).toHaveText('Şifre değişti.');

  const again = await browser.newContext();
  const againPage = await again.newPage();
  await signIn(againPage, { email, password: changed });
  await again.close();
});

test('deactivated member is shown inactive screen', async ({ page, browser }) => {
  const email = uniqueEmail('kapali');
  await signIn(page, ADMIN);
  await addMember(page, { email, displayName: 'Deneme Kapatılan' });

  const other = await browser.newContext();
  const memberPage = await other.newPage();
  await signIn(memberPage, { email, password: NEW_PASSWORD });

  await page.reload();
  const row = page.getByRole('listitem').filter({ hasText: email });
  await row.getByRole('button', { name: 'Kapat' }).click();
  await expect(row).toContainText('Etkin değil');

  await memberPage.reload();
  await expect(memberPage.getByText('Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.')).toBeVisible();
  await memberPage.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(memberPage).toHaveURL(/\/panel\/giris\/$/);

  // Signing in again: Auth refuses the banned user; the message must say why, not blame the connection.
  await memberPage.getByLabel('E-posta').fill(email);
  await memberPage.getByLabel('Şifre', { exact: true }).fill(NEW_PASSWORD);
  await memberPage.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(memberPage.getByRole('alert')).toHaveText('Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.');
  await expect(memberPage).toHaveURL(/\/panel\/giris\/$/);
  await other.close();
});

test('the last admin cannot be removed', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/uyeler/');
  const row = page.getByRole('listitem').filter({ hasText: ADMIN.email });
  await row.getByRole('button', { name: 'Kapat' }).click();
  // Closing one's own account asks first.
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Kendi hesabınızı kapatırsanız panele giremezsiniz. Devam edilsin mi?');
  await dialog.getByRole('button', { name: 'Kapat' }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole('alert')).toHaveText('Takımda en az bir yönetici kalmalı.');
});

test('375px has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/panel/giris/');
  await expect(page.getByRole('heading', { level: 1, name: 'Üye girişi' })).toBeVisible();
  await noHorizontalOverflow(page);

  await signIn(page, ADMIN);
  await noHorizontalOverflow(page);
  const tabs = page.getByRole('navigation', { name: 'Alt menü' });
  await expect(tabs).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Panel menüsü' })).toBeHidden();
  await tabs.getByRole('link', { name: 'Diğer' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Diğer' })).toBeVisible();
  await page.getByRole('link', { name: 'Üyeler' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Üyeler' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: ADMIN.email })).toBeVisible();
  await noHorizontalOverflow(page);
});

test('the page asked for before signing in opens after it; signing out forgets it', async ({ page }) => {
  await page.goto('/panel/kaynaklar/');
  await expect(page).toHaveURL(/\/panel\/giris\/$/);
  await page.getByLabel('E-posta').fill('uye@example.test');
  await page.getByLabel('Şifre', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kaynaklar' })).toBeVisible();
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(page).toHaveURL(/\/panel\/giris\/$/);
  await signIn(page, ADMIN);
});

test('cancelling a member editor gives the focus back to its button', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/panel/uyeler/');
  const row = page.getByRole('listitem').filter({ hasText: 'uye@example.test' });
  for (const name of ['Düzenle', 'Şifre belirle']) {
    await row.getByRole('button', { name }).click();
    await row.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(row.getByRole('button', { name })).toBeFocused();
  }
});
