import test from 'node:test';
import assert from 'node:assert/strict';
import { articleTemplates } from './templates.js';

const CATEGORIES = ['Takımdan', 'Özel Günler', 'FRC Gelişmeleri', 'Teknik'];
// Strings site-integrity.test.js forbids in rendered pages; template text may end up published.
const FORBIDDEN = ['Destek olun', 'Support the team', 'Altın', 'Gümüş', 'Bronz', 'Bronze', ' download', 'Takım sunumu'];

test('the article templates, in order, with database categories; weekly notes last', () => {
  assert.deepEqual(articleTemplates.map(({ id, label, category }) => [id, label, category]), [
    ['bos', 'Boş yazı', 'Takımdan'],
    ['ozel-gun', 'Özel gün', 'Özel Günler'],
    ['frc', 'FRC gelişmesi', 'FRC Gelişmeleri'],
    ['teknik', 'Teknik yazı', 'Teknik'],
    ['haftalik', 'Haftalık notlardan', 'Takımdan'],
  ]);
  assert.deepEqual(articleTemplates[0].paragraphs, []);
  assert.deepEqual(articleTemplates.filter((template) => template.fromNotes).map((template) => template.id), ['haftalik']);
  assert.deepEqual(articleTemplates.find((template) => template.id === 'haftalik').paragraphs, []);
  for (const template of articleTemplates.slice(1, 4)) {
    assert.ok(template.paragraphs.length > 0 && template.paragraphs.every((p) => p.trim()), template.id);
  }
  for (const template of articleTemplates) assert.ok(CATEGORIES.includes(template.category));
});

test('template text avoids the strings the public site forbids', () => {
  const text = JSON.stringify(articleTemplates);
  for (const word of FORBIDDEN) assert.ok(!text.includes(word), word);
});
