// Plan 02 Task 8, step 1: the daily-work acceptance scenario in an Android Chrome emulation at 375×812.
// It runs against the local test environment only (local Supabase from `supabase start`, keys in the
// environment, accounts from supabase/seed.sql) and uses synthetic rows created here with unique
// titles and removed afterwards. It is NOT the real pilot (Plan 02 Task 8, step 3), which the team
// runs with people; passing this file proves nothing about that.
//
// Accounts: uye@example.test (elektrik member), lider@example.test (mekanik lead),
// admin@example.test (admin; edits and cancels the whole-team meeting, which a lead may not).
import { test, expect, devices } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD, noHorizontalOverflow, signIn } from './helpers.js';

const MEMBER = { email: 'uye@example.test', password: DEV_PASSWORD };
const LEAD = { email: 'lider@example.test', password: DEV_PASSWORD };
const ADMIN = { email: 'admin@example.test', password: DEV_PASSWORD };
const PHONE = { ...devices['Pixel 7'], viewport: { width: 375, height: 812 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const EVIDENCE_URL = 'https://example.test/e2e-kanit';
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

// 'YYYY-MM-DD' and 'HH:MM' of an instant on the Istanbul clock, the way the meeting form wants them.
function istanbulInputs(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

async function memberId(db, email) {
  const { data, error } = await db.from('members').select('id').eq('email', email).single();
  expect(error).toBeNull();
  return data.id;
}

// Fixture and cleanup writes go through the service key, so before any of them both Supabase URLs
// (setup: SUPABASE_URL, app build: VITE_SUPABASE_URL) must be the same local instance, exactly
// http://127.0.0.1:54321 or http://localhost:54321 (optional trailing slash, no credentials).
const LOCAL_SUPABASE = /^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/;
function assertLocalSupabase() {
  const setup = process.env.SUPABASE_URL;
  const app = process.env.VITE_SUPABASE_URL;
  if (typeof setup !== 'string' || typeof app !== 'string' || !LOCAL_SUPABASE.test(setup) || setup !== app) {
    throw new Error('Yerel Supabase adresi doğrulanamadı: SUPABASE_URL ve VITE_SUPABASE_URL aynı yerel adres olmalı; yazma yapılmadı.');
  }
}

const created = { meetings: [], tasks: [], announcements: [] };
let phone;
const evidenceHits = [];

test.beforeAll(async ({ browser }) => {
  assertLocalSupabase();
  phone = { member: await browser.newContext(PHONE), lead: await browser.newContext(PHONE), admin: await browser.newContext(PHONE) };
  // The evidence link points at a made-up host; answer it locally so no request leaves the machine.
  // Exact URL only; every request that reaches it is recorded so the test can observe the navigation.
  await phone.member.route(EVIDENCE_URL, (route) => {
    const request = route.request();
    evidenceHits.push({ url: request.url(), navigation: request.isNavigationRequest() });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Deneme kanıtı</title><h1>Deneme kanıtı</h1>' });
  });
});

test.afterAll(async () => {
  try {
    if (created.tasks.length + created.meetings.length + created.announcements.length > 0) {
      assertLocalSupabase();
      const db = service();
      if (created.announcements.length > 0) await db.from('announcements').delete().in('id', created.announcements);
      if (created.tasks.length > 0) await db.from('tasks').delete().in('id', created.tasks);
      if (created.meetings.length > 0) await db.from('meetings').delete().in('id', created.meetings);
    }
  } finally {
    await Promise.all(Object.values(phone || {}).map((context) => context.close()));
  }
});

test('critical announcement: member reads it, clicks Okudum, it persists after reload', async ({ browser }) => {
  assertLocalSupabase();
  const db = service();
  const firstLine = `E2E kritik duyuru ${unique()}`;
  const body = `${firstLine}\nİkinci satır yalnız test verisidir.`;
  const announcement = await db.from('announcements').insert({
    body, subteams: [], importance: 'critical', pinned: false, ends_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
  }).select('id').single();
  expect(announcement.error).toBeNull();
  created.announcements.push(announcement.data.id);

  // Own browser context: sharing phone.member would leave it signed in and break the daily-work test's login.
  const context = await browser.newContext(PHONE);
  try {
    const member = await context.newPage();
    await signIn(member, MEMBER);
    await member.goto('/panel/duyurular/');
    const row = member.getByRole('listitem').filter({ hasText: firstLine });
    await expect(row).toBeVisible();
    await expect(row.locator('.announcement-body')).toHaveCSS('white-space', 'pre-line');
    await expect(row).toContainText('İkinci satır yalnız test verisidir.');
    await noHorizontalOverflow(member);
    await row.getByRole('button', { name: 'Okudum' }).click();
    await expect(row.getByText('Okundu', { exact: true })).toBeVisible();

    await member.reload();
    const reloaded = member.getByRole('listitem').filter({ hasText: firstLine });
    await expect(reloaded.getByText('Okundu', { exact: true })).toBeVisible();
    await expect(reloaded.getByRole('button', { name: 'Okudum' })).toHaveCount(0);
    await noHorizontalOverflow(member);
  } finally {
    await context.close();
  }
});

test('daily work: answer a meeting, open own task, unblock, change time, cancel', async () => {
  test.setTimeout(3 * 60_000);
  const db = service();
  const tag = unique();
  const meetingTitle = `E2E toplantı ${tag} ${'W'.repeat(38)}`;
  const ownTitle = `E2E elektrik işi ${tag}`;
  const drawingTitle = `E2E mekanik çizim ${tag}`;
  const waitingTitle = `E2E bekleyen montaj ${tag}`;
  const [memberUuid, leadUuid] = await Promise.all([memberId(db, MEMBER.email), memberId(db, LEAD.email)]);

  // Synthetic fixture: a whole-team meeting soon, one evidence task, and a mechanical drawing
  // (under review, led by the lead) that the member's electrical task waits for.
  const start = new Date(Date.now() + 30 * 60_000);
  const end = new Date(Date.now() + 90 * 60_000);
  const meeting = await db.from('meetings').insert({
    title: meetingTitle, starts_at: start.toISOString(), ends_at: end.toISOString(), location: 'E2E atölye', subteams: [],
  }).select('id').single();
  expect(meeting.error).toBeNull();
  created.meetings.push(meeting.data.id);

  const own = await db.from('tasks').insert({
    title: ownTitle, subteam: 'elektrik', owner_id: memberUuid, done_criteria: 'Kablolar bağlı', status: 'in_progress', evidence_url: EVIDENCE_URL,
  }).select('id').single();
  const drawing = await db.from('tasks').insert({
    title: drawingTitle, subteam: 'mekanik', owner_id: leadUuid, done_criteria: 'Çizim kesinleşti', status: 'review',
  }).select('id').single();
  const waiting = await db.from('tasks').insert({
    title: waitingTitle, subteam: 'elektrik', owner_id: memberUuid, done_criteria: 'Montaj bitti', status: 'waiting', waiting_on_subteam: 'mekanik',
  }).select('id').single();
  for (const row of [own, drawing, waiting]) { expect(row.error).toBeNull(); created.tasks.push(row.data.id); }
  const dependency = await db.from('task_dependencies').insert({ task_id: waiting.data.id, depends_on: drawing.data.id });
  expect(dependency.error).toBeNull();

  // 1. The member sees the meeting on Bugün, answers, opens the own task and its evidence, comes back.
  const member = await phone.member.newPage();
  await signIn(member, MEMBER);
  await noHorizontalOverflow(member);
  await expect(member.getByRole('link', { name: meetingTitle })).toHaveAttribute('href', `/panel/takvim/${meeting.data.id}/`);
  await expect(member.getByRole('link', { name: ownTitle })).toHaveAttribute('href', `/panel/islerim/${own.data.id}/`);
  await member.getByRole('button', { name: 'Katılacağım' }).click();
  await expect(member.getByText('Yanıtınız kaydedildi: Katılacağım.')).toBeVisible();
  await noHorizontalOverflow(member);

  await member.getByRole('link', { name: 'İşlerim' }).first().click();
  await expect(member.getByRole('heading', { level: 1, name: 'İşlerim' })).toBeVisible();
  await noHorizontalOverflow(member);
  await member.getByRole('link', { name: ownTitle }).click();
  await expect(member.getByRole('heading', { level: 1, name: ownTitle })).toBeVisible();
  await noHorizontalOverflow(member);
  const evidence = member.getByRole('link', { name: 'Kanıtı aç' });
  await expect(evidence).toHaveAttribute('href', EVIDENCE_URL);
  const [popup] = await Promise.all([member.waitForEvent('popup'), evidence.click()]);
  // The popup must navigate to exactly the evidence URL (answered locally by the route above).
  await expect.poll(() => evidenceHits.some((hit) => hit.url === EVIDENCE_URL && hit.navigation)).toBe(true);
  await expect(popup).toHaveURL(EVIDENCE_URL);
  await popup.close();
  await member.goBack();
  await expect(member.getByRole('heading', { level: 1, name: 'İşlerim' })).toBeVisible();
  await noHorizontalOverflow(member);

  // 2. The lead finishes the drawing; the member's inbox says the awaited work is done.
  const lead = await phone.lead.newPage();
  await signIn(lead, LEAD);
  await lead.goto(`/panel/islerim/${drawing.data.id}/`);
  await expect(lead.getByRole('heading', { level: 1, name: drawingTitle })).toBeVisible();
  await lead.getByRole('button', { name: 'Tamam yap' }).click();
  await expect(lead.getByText('Durum güncellendi: Tamam.')).toBeVisible();
  await noHorizontalOverflow(lead);
  await member.goto('/panel/gelen/');
  await expect(member.getByText(`Beklediğiniz iş tamamlandı: ${drawingTitle}`)).toBeVisible();
  await noHorizontalOverflow(member);

  // 3. The admin moves the meeting: the member's answer resets and Bugün says "Saat değişti".
  const admin = await phone.admin.newPage();
  await signIn(admin, ADMIN);
  await admin.goto(`/panel/takvim/${meeting.data.id}/duzenle/`);
  const moved = istanbulInputs(new Date(Date.now() + 3 * 3600_000));
  const movedEnd = istanbulInputs(new Date(Date.now() + 4 * 3600_000));
  await admin.getByLabel('Tarih').fill(moved.date);
  await admin.getByLabel('Başlangıç').fill(moved.time);
  await admin.getByLabel('Bitiş').fill(movedEnd.time);
  await admin.getByRole('button', { name: 'Kaydet' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: meetingTitle })).toBeVisible();
  await noHorizontalOverflow(admin);
  await member.goto('/panel/');
  await expect(member.getByText('Saat değişti')).toBeVisible();
  await expect(member.getByText('Henüz yanıt vermediniz.')).toBeVisible();
  await noHorizontalOverflow(member);

  // 4. The admin cancels it: the answer buttons are gone for the member.
  await admin.getByText('İptal et', { exact: true }).click();
  await admin.getByLabel('İptal nedeni').fill('E2E deneme iptali');
  await admin.getByRole('button', { name: 'Toplantıyı iptal et' }).click();
  await expect(admin.getByText('İptal edildi · E2E deneme iptali')).toBeVisible();
  await member.goto(`/panel/takvim/${meeting.data.id}/`);
  await expect(member.getByText('İptal edildi · E2E deneme iptali')).toBeVisible();
  await expect(member.getByRole('button', { name: 'Katılacağım' })).toHaveCount(0);
  await noHorizontalOverflow(member);

  // The Takvim list keeps the compact badge apart from the reason, which wraps as plain text.
  await member.goto('/panel/takvim/');
  const row = member.getByRole('listitem').filter({ hasText: meetingTitle });
  await expect(row.getByText('İptal edildi', { exact: true })).toBeVisible();
  await expect(row.getByText('İptal nedeni:')).toBeVisible();
  await expect(row).toContainText('E2E deneme iptali');
  await expect(row.locator('.cal-time')).toHaveText(/^\d{2}\.\d{2}(?:–| – \d{1,2} \p{L}+ )\d{2}\.\d{2}$/u);
  await noHorizontalOverflow(member);
});
