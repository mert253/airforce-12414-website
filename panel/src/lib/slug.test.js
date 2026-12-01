import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify, isValidSlug } from './slug.js';

test('slugify handles Turkish letters and punctuation', () => {
  assert.equal(slugify('Atölyede Bu Hafta!'), 'atolyede-bu-hafta');
  assert.equal(slugify('İlk Robotumuz: Pegasus'), 'ilk-robotumuz-pegasus');
  assert.equal(slugify('  Şubat — Çğüöış  '), 'subat-cguois');
  assert.equal(slugify('!!!'), '');
});

test('slugify output always matches the database slug rule', () => {
  for (const title of ['A--B', '2027 FRC Sezonu', 'Ğ', 'ÂÎÛ âîû', 'x'.repeat(200), 'Bölüm 1/2']) {
    const slug = slugify(title);
    assert.ok(slug === '' || isValidSlug(slug), `${title} -> ${slug}`);
    assert.ok(slug.length <= 80, slug);
  }
});

test('isValidSlug follows the articles.slug check', () => {
  assert.equal(isValidSlug('deneme-haber'), true);
  assert.equal(isValidSlug('Deneme'), false);
  assert.equal(isValidSlug('-a'), false);
  assert.equal(isValidSlug('a--b'), false);
  assert.equal(isValidSlug(''), false);
});
