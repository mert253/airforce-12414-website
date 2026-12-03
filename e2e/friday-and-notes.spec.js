// Two happy paths of Plan 03 against the local test environment only (local Supabase from
// `supabase start`, keys in the environment, accounts from supabase/seed.sql):
//   1. a PM submits the Friday close (merges two duplicate tasks) and the result survives a reload;
//   2. a news author picks an eligible weekly note, creates a news draft, and the draft is saved
//      (and not published).
// Every test builds its own synthetic fixture (a throwaway subteam with a unique slug, its own
// notes/tasks, and for the PM a throwaway member) through the service key, and removes it
// afterwards, so nothing shared with the other specs is edited and nothing is left behind.
// Before any service write, SUPABASE_URL and VITE_SUPABASE_URL must be the same loopback instance.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD, noHorizontalOverflow, signIn } from './helpers.js';
import { recentWeeks, weekLabel } from '../panel/src/lib/weeks.js';

test.use({ viewport: { width: 375, height: 812 } });

const AUTHOR = { email: 'yazar@example.test', password: DEV_PASSWORD };

// Exactly http://127.0.0.1:54321 or http://localhost:54321 (optional trailing slash, no credentials).
const LOCAL_SUPABASE = /^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/;
function assertLocalSupabase() {
  const setup = process.env.SUPABASE_URL;
  const app = process.env.VITE_SUPABASE_URL;
  if (typeof setup !== 'string' || typeof app !== 'string' || !LOCAL_SUPABASE.test(setup) || setup !== app) {
    throw new Error('Yerel Supabase adresi doğrulanamadı: SUPABASE_URL ve VITE_SUPABASE_URL aynı yerel adres olmalı; yazma yapılmadı.');
  }
}

function service() {
  assertLocalSupabase();
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const ok = (result) => { expect(result.error).toBeNull(); return result.data; };

// A throwaway subteam; its slug and name carry the test's tag, so rows never collide with the seed
// or with another test.
async function createSubteam(db, tag) {
  const slug = `e2e-${tag}`;
  const name = `E2E Ekip ${tag}`;
  ok(await db.from('subteams').insert({ slug, name_tr: name, name_en: `E2E Team ${tag}`, sort: 900 }));
  return { slug, name };
}

// A throwaway active member with the pm grant (local auth user + members row + grant).
async function createPm(db, tag) {
  const email = `e2e-pm-${tag}@example.test`;
  const season = Number(ok(await db.from('settings').select('value').eq('key', 'current_season').single()).value);
  const user = await db.auth.admin.createUser({ email, password: DEV_PASSWORD, email_confirm: true });
  expect(user.error).toBeNull();
  const id = user.data.user.id;
  ok(await db.from('members').insert({ id, email, display_name: `E2E Kaptan ${tag}`, season }));
  ok(await db.from('member_grants').insert({ member_id: id, grant: 'pm' }));
  return { id, email, password: DEV_PASSWORD };
}

// Removes everything a test created. Each step runs even if an earlier one failed; failures are
// reported together so a leftover is never silent.
async function cleanup(db, { subteam, memberIds = [], taskIds = [], articleIds = [] }) {
  const failures = [];
  const step = async (label, run) => {
    const { error } = await run();
    if (error) failures.push(`${label}: ${error.message}`);
  };
  if (memberIds.length) await step('notifications', () => db.from('notifications').delete().in('recipient_id', memberIds));
  if (taskIds.length) await step('audit tasks', () => db.from('audit_log').delete().eq('target_type', 'task').in('target_id', taskIds));
  if (articleIds.length) {
    await step('note_usages', () => db.from('note_usages').delete().in('article_id', articleIds));
    await step('article_versions', () => db.from('article_versions').delete().in('article_id', articleIds));
    await step('articles', () => db.from('articles').delete().in('id', articleIds));
  }
  if (subteam) await step('weekly_notes', () => db.from('weekly_notes').delete().eq('subteam', subteam));
  if (taskIds.length) await step('tasks', () => db.from('tasks').delete().in('id', taskIds));
  if (memberIds.length) {
    await step('member_grants', () => db.from('member_grants').delete().in('member_id', memberIds));
    await step('subteam_members', () => db.from('subteam_members').delete().in('member_id', memberIds));
    await step('members', () => db.from('members').delete().in('id', memberIds));
    for (const id of memberIds) await step('auth user', () => db.auth.admin.deleteUser(id));
  }
  if (subteam) await step('subteams', () => db.from('subteams').delete().eq('slug', subteam));
  if (failures.length) throw new Error(`E2E temizliği tamamlanamadı:\n${failures.join('\n')}`);
}

test('PM: Cuma kapanışında iki kopya görevi birleştirir; sonuç yenilemeden sonra da durur', async ({ page }) => {
  const db = service();
  const tag = unique();
  const track = { subteam: null, memberIds: [], taskIds: [] };
  try {
    const team = await createSubteam(db, tag);
    track.subteam = team.slug;
    const pm = await createPm(db, tag);
    track.memberIds.push(pm.id);

    const keepTitle = `E2E korunacak görev ${tag}`;
    const dropTitle = `E2E kopya görev ${tag}`;
    const insertTask = async (title) => {
      const row = ok(await db.from('tasks').insert({
        title, subteam: team.slug, owner_id: pm.id, done_criteria: 'Aynı sorun kaydedildi', status: 'open',
      }).select('id').single());
      track.taskIds.push(row.id);
      return row.id;
    };
    const keepId = await insertTask(keepTitle);
    const dropId = await insertTask(dropTitle);

    await signIn(page, pm);
    await page.goto('/panel/cuma/');
    await expect(page.getByRole('heading', { level: 1, name: 'Cuma kapanışı' })).toBeVisible();
    // The throwaway subteam has no note for this week, so the close lists it as missing.
    await expect(page.getByRole('listitem').filter({ hasText: team.name })).toContainText('Bu haftanın notu eksik');

    const card = page.getByRole('region', { name: 'Aynı sorunu kaydetmiş iki görev' });
    await card.getByLabel('Ekip').selectOption({ label: team.name });
    await card.getByLabel('Korunacak görev').selectOption(keepId);
    await card.getByLabel('Kapatılacak kopya görev').selectOption(dropId);
    await card.getByRole('button', { name: 'Birleştir' }).click();
    const dialog = page.getByRole('dialog', { name: 'Görevleri birleştir' });
    await expect(dialog).toContainText(dropTitle);
    await dialog.getByRole('button', { name: 'Birleştir' }).click();

    const result = card.getByRole('status').filter({ hasText: 'kapatıldı' });
    await expect(result).toContainText(dropTitle);
    await expect(result.getByRole('link', { name: keepTitle })).toHaveAttribute('href', `/panel/islerim/${keepId}/`);

    // Persisted in the database: the copy is closed and points to the kept task, the kept task is untouched.
    const [drop, keep] = await Promise.all([
      db.from('tasks').select('status, evidence_url').eq('id', dropId).single().then(ok),
      db.from('tasks').select('status, evidence_url').eq('id', keepId).single().then(ok),
    ]);
    expect(drop).toEqual({ status: 'done', evidence_url: `merged:${keepId}` });
    expect(keep.status).toBe('open');
    const audit = ok(await db.from('audit_log').select('actor, details').eq('action', 'task.merge').eq('target_id', dropId));
    expect(audit).toHaveLength(1);
    expect(audit[0].actor).toBe(pm.id);
    expect(audit[0].details).toMatchObject({ keep: keepId, drop: dropId, subteam: team.slug });

    // After a reload the screen reads the same state back: only one open task is left in the team.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Cuma kapanışı' })).toBeVisible();
    const reloaded = page.getByRole('region', { name: 'Aynı sorunu kaydetmiş iki görev' });
    await reloaded.getByLabel('Ekip').selectOption({ label: team.name });
    await expect(reloaded.getByText('Bu ekipte birleştirilecek iki açık görev yok.')).toBeVisible();
    await expect(reloaded.getByLabel('Kapatılacak kopya görev')).toHaveCount(0);
    // The kept task is still open and readable.
    await page.goto(`/panel/islerim/${keepId}/`);
    await expect(page.getByRole('heading', { level: 1, name: keepTitle })).toBeVisible();
    await noHorizontalOverflow(page);
  } finally {
    await cleanup(db, track);
  }
});

test('yazar: onaylı haftalık notu seçer, haber taslağı oluşturur; taslak kaydedilir, yayımlanmaz', async ({ page }) => {
  const db = service();
  const tag = unique();
  const track = { subteam: null, articleIds: [] };
  try {
    const team = await createSubteam(db, tag);
    track.subteam = team.slug;
    const [thisWeek, lastWeek] = recentWeeks(new Date(), 2);
    const excerpt = `E2E dış metin ${tag}`;
    // Eligible: the lead approved an outward text. Not eligible: last week's note has none; its
    // inner fields carry a marker that must never reach the draft.
    const eligible = ok(await db.from('weekly_notes').insert({
      subteam: team.slug, week_start: thisWeek, done: 'İç not yalnız ekipte kalır', public_excerpt: excerpt,
    }).select('id').single());
    const plain = ok(await db.from('weekly_notes').insert({
      subteam: team.slug, week_start: lastWeek, done: 'E2E_ICERIK_SIZMAMALI', needs_help: 'E2E_ICERIK_SIZMAMALI',
    }).select('id').single());

    await signIn(page, AUTHOR);
    await page.goto('/panel/haberler/yeni/');
    await expect(page.getByRole('heading', { level: 1, name: 'Yeni haber' })).toBeVisible();
    await page.getByRole('radio', { name: /^Haftalık notlardan/ }).check();
    const form = page.getByRole('form', { name: 'Haftalık notlardan haber' });
    await form.getByLabel('Ekip', { exact: true }).selectOption({ label: team.name });

    const eligibleBox = form.getByRole('checkbox', { name: `${team.name} · ${weekLabel(thisWeek)}`, exact: true });
    const plainBox = form.getByRole('checkbox', { name: `${team.name} · ${weekLabel(lastWeek)}`, exact: true });
    await expect(eligibleBox).toBeEnabled();
    await expect(plainBox).toBeDisabled();
    await expect(form.getByText(excerpt)).toBeVisible();
    await expect(form.getByText('E2E_ICERIK_SIZMAMALI')).toHaveCount(0);
    await expect(form.getByRole('button', { name: 'Taslak oluştur' })).toBeDisabled();

    await eligibleBox.check();
    await expect(form.getByText('1 not seçildi.')).toBeVisible();
    const title = `E2E haber taslağı ${tag}`;
    const slug = `e2e-haber-${tag}`;
    await form.getByLabel('Başlık').fill(title);
    await form.getByLabel('Adres').fill(slug);
    await form.getByRole('button', { name: 'Taslak oluştur' }).click();

    await expect(page).toHaveURL(/\/panel\/haberler\/[0-9a-f-]{36}\/$/);
    const articleId = page.url().match(/\/haberler\/([0-9a-f-]{36})\//)[1];
    track.articleIds.push(articleId);
    await expect(page.getByLabel('Başlık')).toHaveValue(title);
    await expect(page.getByLabel('Paragraf 1')).toHaveValue(`${team.name}: ${excerpt}`);

    // Persisted: an unpublished TR draft by the author, built from the outward text only.
    const article = ok(await db.from('articles').select('slug, category, created_by').eq('id', articleId).single());
    expect(article).toMatchObject({ slug, category: 'Takımdan' });
    const author = ok(await db.from('members').select('id').eq('email', AUTHOR.email).single());
    expect(article.created_by).toBe(author.id);
    const versions = ok(await db.from('article_versions').select('lang, status, title, summary, paragraphs, author_id').eq('article_id', articleId));
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      lang: 'tr', status: 'draft', title, summary: `${team.name}: ${excerpt}`,
      paragraphs: [`${team.name}: ${excerpt}`], author_id: author.id,
    });
    expect(JSON.stringify(versions)).not.toContain('E2E_ICERIK_SIZMAMALI');
    const usages = ok(await db.from('note_usages').select('note_id').eq('article_id', articleId));
    expect(usages.map((row) => row.note_id)).toEqual([eligible.id]);
    expect(usages.map((row) => row.note_id)).not.toContain(plain.id);
    // Not published: nothing is live and no publish request exists for it.
    expect(ok(await db.from('desired_live').select('article_id').eq('article_id', articleId))).toEqual([]);
    expect(ok(await db.from('publish_requests').select('id').eq('article_id', articleId))).toEqual([]);

    // The draft is still there after a reload.
    await page.reload();
    await expect(page.getByLabel('Başlık')).toHaveValue(title);
    await expect(page.getByLabel('Paragraf 1')).toHaveValue(`${team.name}: ${excerpt}`);
    await noHorizontalOverflow(page);
  } finally {
    await cleanup(db, track);
  }
});
