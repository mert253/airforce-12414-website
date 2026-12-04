// "Haftalık notlardan başlat": rows for the picker. Only the outward fields ever get here: the
// screen selects `id, subteam, week_start, public_excerpt, image_asset_id` and nothing else, and
// these functions copy no other field even if a row happens to carry one.
import { weekLabel } from './weeks.js';

const blank = (text) => !text || !text.trim();

// Text announced under the list: how many notes feed the draft, and how many cannot be used.
export function selectionSummary(rows, selected) {
  const usable = rows.filter((row) => row.hasExcerpt && selected.includes(row.noteId)).length;
  const missing = rows.filter((row) => !row.hasExcerpt).length;
  const main = usable === 0 ? 'Henüz not seçilmedi.' : `${usable} not seçildi.`;
  return missing > 0 ? `${main} ${missing} notta liderin dış metni olmadığı için seçilemez.` : main;
}

// subteams: [{ slug, name }] in display order. Newest week first, then subteam order.
export function pickerRows(notes, usages, subteams) {
  const order = new Map(subteams.map((team, index) => [team.slug, index]));
  const names = Object.fromEntries(subteams.map((team) => [team.slug, team.name]));
  return notes
    .map((note) => ({
      noteId: note.id,
      subteam: note.subteam,
      subteamName: names[note.subteam] || note.subteam,
      week: note.week_start,
      excerpt: blank(note.public_excerpt) ? '' : note.public_excerpt.trim(),
      hasExcerpt: !blank(note.public_excerpt),
      usedIn: usages.filter((usage) => usage.note_id === note.id).map((usage) => usage.title),
    }))
    .sort((a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : 0)
      || (order.get(a.subteam) ?? 99) - (order.get(b.subteam) ?? 99));
}

// note_usages rows -> { note_id, title }: the TR title of the article, or its address when untitled.
export function usageTitles(usages, articles, versions) {
  return usages.map((usage) => {
    const article = articles.find((item) => item.id === usage.article_id);
    const title = versions
      .filter((version) => version.article_id === usage.article_id && version.lang === 'tr' && !blank(version.title))
      .sort((a, b) => b.number - a.number)[0]?.title;
    return { note_id: usage.note_id, title: title || article?.slug || 'Başlıksız haber' };
  });
}

export function usageWarning(row) {
  return row.usedIn.length > 0 ? `Şu haberde kullanıldı: ${row.usedIn.join(', ')}` : '';
}

export function filterRows(rows, { subteam = '', week = '' } = {}) {
  return rows.filter((row) => (!subteam || row.subteam === subteam) && (!week || row.week === week));
}

// Selected ids that can actually go into a draft (rows without an excerpt are skipped).
export function selectableIds(rows, selected) {
  const usable = new Set(rows.filter((row) => row.hasExcerpt).map((row) => row.noteId));
  return selected.filter((id) => usable.has(id));
}

// The `skipped` list of create_article_from_notes is shown above the editor that opens next. It is
// kept as ready-made labels ("Mekanik (11–17 Ocak)") for that one editor and read out once.
const SKIPPED_KEY = 'haci.skippedNotes';

export function rememberSkipped(storage, articleId, skipped, rows) {
  if (!storage) return;
  const labels = skipped.map((item) => {
    const row = rows.find((candidate) => candidate.noteId === item.noteId);
    return row ? `${row.subteamName} (${weekLabel(row.week)})` : item.subteam;
  });
  try {
    if (labels.length === 0) storage.removeItem(SKIPPED_KEY);
    else storage.setItem(SKIPPED_KEY, JSON.stringify({ articleId, labels }));
  } catch { /* a full or blocked storage only hides the notice */ }
}

export function takeSkipped(storage, articleId) {
  if (!storage) return [];
  try {
    const stored = JSON.parse(storage.getItem(SKIPPED_KEY) || 'null');
    if (!stored || stored.articleId !== articleId) return [];
    storage.removeItem(SKIPPED_KEY);
    return Array.isArray(stored.labels) ? stored.labels.filter((label) => typeof label === 'string') : [];
  } catch {
    return [];
  }
}

// Suggested title from the newest selected week.
export function draftTitle(rows, selected) {
  const weeks = rows.filter((row) => selected.includes(row.noteId)).map((row) => row.week).sort();
  return weeks.length > 0 ? `Haftalık notlar · ${weekLabel(weeks.at(-1))}` : '';
}
