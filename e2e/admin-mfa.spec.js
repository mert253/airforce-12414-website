// Two-step sign-in for admins: first setup, a later sign-in, and a lost phone. Uses its own
// second admin and closes that account at the end (login.spec.js needs a single admin).
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { totp } from '../scripts/test-totp.mjs';
import { ADMIN, NEW_PASSWORD, addMember, noHorizontalOverflow, signIn, submitCode, submitPassword, uniqueEmail } from './helpers.js';

const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const today = (page) => page.getByRole('heading', { level: 1, name: 'Bugün' });
const setupTitle = (page) => page.getByRole('heading', { level: 1, name: 'İki adımlı doğrulamayı kurun' });

async function setUp(page) {
  await expect(setupTitle(page)).toBeVisible();
  const qr = page.getByRole('img', { name: 'Doğrulama uygulaması için QR kodu' });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((image) => image.decode().then(() => image.naturalWidth > 0))).toBe(true);
  await page.getByText('QR kodunu okutamıyorum').click();
  const secret = (await page.locator('.mfa-secret code').textContent()).replace(/\s/g, '');
  await submitCode(page, totp(secret));
  await expect(today(page)).toBeVisible();
  return secret;
}

test('admin sets up, signs in again with a code, and recovers from a lost phone', async ({ page, browser }) => {
  const email = uniqueEmail('yonetici');
  await signIn(page, ADMIN);
  await addMember(page, { email, displayName: 'Deneme İkinci Yönetici', grants: ['Yönetici'] });
  const { data: member } = await service().from('members').select('id').eq('email', email).single();

  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const phone = await context.newPage();
  try {
    await submitPassword(phone, { email, password: NEW_PASSWORD });
    await expect(setupTitle(phone)).toBeVisible();
    await expect(phone.getByLabel('Doğrulama kodu')).toBeVisible();
    await noHorizontalOverflow(phone);

    // Leaving halfway does not block a second attempt.
    await phone.reload();
    const secret = await setUp(phone);

    // Later sign-in: only the code; a wrong or malformed one is refused.
    await phone.evaluate(() => localStorage.clear());
    await submitPassword(phone, { email, password: NEW_PASSWORD });
    await expect(phone.getByRole('heading', { level: 1, name: 'İki adımlı doğrulama' })).toBeVisible();
    await submitCode(phone, '12');
    await expect(phone.getByText('Uygulamadaki 6 haneli kodu yazın.')).toBeVisible();
    await submitCode(phone, totp(secret, Date.now() - 3_600_000));
    await expect(phone.getByRole('alert')).toContainText('Kod hatalı ya da süresi geçmiş.');
    // A deep link does not get around the second step.
    await phone.goto('/panel/uyeler/');
    await expect(phone.getByRole('heading', { level: 1, name: 'İki adımlı doğrulama' })).toBeVisible();
    await submitCode(phone, totp(secret));
    await expect(phone.getByRole('heading', { level: 1, name: 'Üyeler' })).toBeVisible();

    // Lost phone: the factor is removed outside the panel, then setup runs again.
    const { data: factors } = await service().auth.admin.mfa.listFactors({ userId: member.id });
    for (const factor of factors.factors) await service().auth.admin.mfa.deleteFactor({ id: factor.id, userId: member.id });
    await phone.evaluate(() => localStorage.clear());
    await submitPassword(phone, { email, password: NEW_PASSWORD });
    const renewed = await setUp(phone);
    expect(renewed).not.toBe(secret);
  } finally {
    await context.close();
    await service().from('members').update({ status: 'inactive' }).eq('id', member.id);
  }
});
