import test from 'node:test';
import assert from 'node:assert/strict';
import { menuFor } from './nav.js';

test('menuFor gives four tabs to every member and role items under Diğer', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [{ slug: 'elektrik', isLead: false }] };
  assert.deepEqual(menuFor(base).tabs.map(t => t.label), ['Bugün', 'İşlerim', 'Takvim', 'Diğer']);
  assert.deepEqual(menuFor(base).more.map(i => i.id), ['logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['author'] }).more.map(i => i.id), ['news', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['publisher', 'admin'] }).more.map(i => i.id), ['news', 'desk', 'media', 'members', 'logout']);
});

test('menuFor shows Medya to media, mentor and pm grants without the news items', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [] };
  assert.deepEqual(menuFor({ ...base, grants: ['media'] }).more.map(i => i.id), ['media', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['pm'] }).more.map(i => i.id), ['media', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['mentor'] }).more.map(i => i.id), ['media', 'logout']);
});

test('menuFor tab and item paths', () => {
  const menu = menuFor({ id: 'u', displayName: 'A', grants: ['publisher', 'admin'], subteams: [] });
  assert.deepEqual(menu.tabs.map(t => t.path), ['/panel/', '/panel/islerim/', '/panel/takvim/', '/panel/diger/']);
  assert.deepEqual(menu.more.map(i => [i.label, i.path]), [
    ['Haberler', '/panel/haberler/'],
    ['Yayın masası', '/panel/yayin/'],
    ['Medya', '/panel/medya/'],
    ['Üyeler', '/panel/uyeler/'],
    ['Çıkış', null],
  ]);
});
