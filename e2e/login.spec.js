import { test, expect } from '@playwright/test';
import { ADMIN, NEW_PASSWORD, acceptInvite, createInvite, noHorizontalOverflow, signIn, uniqueEmail } from './helpers.js';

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

test('invite → accept → password → Bugün', async ({ page, browser }) => {
  const email = uniqueEmail('davet');
  await signIn(page, ADMIN);
  const link = await createInvite(page, { email, displayName: 'Deneme Davetli', subteams: ['Elektrik'], grants: ['Yazar'] });

  const invitee = await browser.newContext();
  const memberPage = await invitee.newPage();
  await acceptInvite(memberPage, link, { email });
  // Desktop: the "Diğer" items sit in the left menu; an author sees Haberler but not Üyeler.
  const menu = memberPage.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(menu.getByRole('link', { name: 'Haberler' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Üyeler' })).toHaveCount(0);
  await invitee.close();

  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: email })).toContainText('Etkin');
});

test('deactivated member is shown inactive screen', async ({ page, browser }) => {
  const email = uniqueEmail('kapali');
  await signIn(page, ADMIN);
  const link = await createInvite(page, { email, displayName: 'Deneme Kapatılan' });

  const invitee = await browser.newContext();
  const memberPage = await invitee.newPage();
  await acceptInvite(memberPage, link, { email });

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
  await invitee.close();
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
