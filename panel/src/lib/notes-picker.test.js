import test from 'node:test';
import assert from 'node:assert/strict';
import {
  draftTitle, filterRows, pickerRows, rememberSkipped, selectableIds, selectionSummary, takeSkipped, usageWarning, usageTitles,
} from './notes-picker.js';

const subteams = [
  { slug: 'mekanik', name: 'Mekanik' },
  { slug: 'yazilim', name: 'Yazılım' },
  { slug: 'elektrik', name: 'Elektrik' },
];
const notes = [
  { id: 'n1', subteam: 'elektrik', week_start: '2027-01-11', public_excerpt: '  Pano bitti.  ', image_asset_id: null },
  { id: 'n2', subteam: 'mekanik', week_start: '2027-01-11', public_excerpt: '', image_asset_id: null },
  { id: 'n3', subteam: 'mekanik', week_start: '2027-01-04', public_excerpt: 'Şasi hazır.', image_asset_id: null },
  { id: 'n4', subteam: 'yazilim', week_start: '2027-01-11', public_excerpt: ' \n ', image_asset_id: null },
];

test('pickerRows: newest week first, then subteam order, only the outward fields', () => {
  const rows = pickerRows(notes, [], subteams);
  assert.deepEqual(rows.map((row) => row.noteId), ['n2', 'n4', 'n1', 'n3']);
  assert.deepEqual(Object.keys(rows[0]).sort(),
    ['excerpt', 'hasExcerpt', 'noteId', 'subteam', 'subteamName', 'usedIn', 'week']);
});

test('pickerRows never carries an inner field even when the row has one', () => {
  const [row] = pickerRows([{ ...notes[0], needs_help: 'INTERNAL_MARKER', done: 'INTERNAL_DONE' }], [], subteams);
  assert.equal(JSON.stringify(row).includes('INTERNAL'), false);
});

test('rows without excerpt are disabled', () => {
  const rows = Object.fromEntries(pickerRows(notes, [], subteams).map((row) => [row.noteId, row]));
  assert.equal(rows.n2.hasExcerpt, false);
  assert.equal(rows.n4.hasExcerpt, false);
  assert.equal(rows.n1.hasExcerpt, true);
  assert.equal(rows.n1.excerpt, 'Pano bitti.');
  assert.deepEqual(selectableIds(Object.values(rows), ['n1', 'n2', 'n4']), ['n1']);
});

test('note already used in a draft shows a warning', () => {
  const usages = [{ note_id: 'n1', title: 'Haftanın notları' }, { note_id: 'n1', title: 'İkinci haber' }, { note_id: 'n3', title: 'Başka' }];
  const rows = Object.fromEntries(pickerRows(notes, usages, subteams).map((row) => [row.noteId, row]));
  assert.deepEqual(rows.n1.usedIn, ['Haftanın notları', 'İkinci haber']);
  assert.deepEqual(rows.n2.usedIn, []);
  assert.equal(usageWarning(rows.n1), 'Şu haberde kullanıldı: Haftanın notları, İkinci haber');
  assert.equal(usageWarning(rows.n2), '');
});

test('usageTitles uses the TR title, then the slug, one entry per usage', () => {
  const usages = [{ note_id: 'n1', article_id: 'a1' }, { note_id: 'n3', article_id: 'a2' }];
  const articles = [{ id: 'a1', slug: 'bir' }, { id: 'a2', slug: 'iki' }];
  const versions = [{ article_id: 'a1', lang: 'tr', title: 'Bir başlık', number: 1 }, { article_id: 'a2', lang: 'tr', title: ' ', number: 1 }];
  assert.deepEqual(usageTitles(usages, articles, versions), [
    { note_id: 'n1', title: 'Bir başlık' },
    { note_id: 'n3', title: 'iki' },
  ]);
});

test('filterRows by subteam and week', () => {
  const rows = pickerRows(notes, [], subteams);
  assert.deepEqual(filterRows(rows, { subteam: 'mekanik' }).map((row) => row.noteId), ['n2', 'n3']);
  assert.deepEqual(filterRows(rows, { week: '2027-01-04' }).map((row) => row.noteId), ['n3']);
  assert.deepEqual(filterRows(rows, { subteam: 'mekanik', week: '2027-01-11' }).map((row) => row.noteId), ['n2']);
  assert.equal(filterRows(rows, {}).length, 4);
});

test('skipped notes are remembered once for the editor that opens next', () => {
  const store = new Map();
  const storage = { setItem: (key, value) => store.set(key, value), getItem: (key) => store.get(key) ?? null, removeItem: (key) => store.delete(key) };
  const rows = pickerRows(notes, [], subteams);
  rememberSkipped(storage, 'a1', [{ noteId: 'n2', subteam: 'mekanik', reason: 'no_excerpt' }, { noteId: 'zz', subteam: 'yazilim', reason: 'no_excerpt' }], rows);
  assert.deepEqual(takeSkipped(storage, 'other'), []);
  assert.deepEqual(takeSkipped(storage, 'a1'), ['Mekanik (11–17 Ocak)', 'yazilim'], 'a note missing from the list falls back to its subteam slug');
  assert.deepEqual(takeSkipped(storage, 'a1'), [], 'shown once');
  rememberSkipped(storage, 'a2', [], rows);
  assert.deepEqual(takeSkipped(storage, 'a2'), []);
  assert.deepEqual(takeSkipped(null, 'a2'), []);
});

test('selectionSummary counts usable selections and unselectable notes', () => {
  const rows = pickerRows(notes, [], subteams);
  assert.equal(selectionSummary(rows, []), 'Henüz not seçilmedi. 2 notta liderin dış metni olmadığı için seçilemez.');
  assert.equal(selectionSummary(rows, ['n1', 'n2']), '1 not seçildi. 2 notta liderin dış metni olmadığı için seçilemez.');
  assert.equal(selectionSummary(pickerRows([notes[0]], [], subteams), ['n1']), '1 not seçildi.');
});

test('draftTitle suggests the week of the newest selected note', () => {
  const rows = pickerRows(notes, [], subteams);
  assert.equal(draftTitle(rows, ['n1']), 'Haftalık notlar · 11–17 Ocak');
  assert.equal(draftTitle(rows, ['n3']), 'Haftalık notlar · 4–10 Ocak');
  assert.equal(draftTitle(rows, []), '');
});
