import test from 'node:test';
import assert from 'node:assert/strict';
import { menuFor, groupMore } from './nav.js';

const EVERYONE = ['announcements', 'resources', 'weekly'];

test('menuFor gives four tabs to every member and role items under Diğer', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [{ slug: 'elektrik', isLead: false }] };
  assert.deepEqual(menuFor(base).tabs.map(t => t.label), ['Bugün', 'İşlerim', 'Takvim', 'Diğer']);
  assert.deepEqual(menuFor(base).more.map(i => i.id), [...EVERYONE, 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['author'] }).more.map(i => i.id), [...EVERYONE, 'news', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['publisher', 'admin'] }).more.map(i => i.id), [...EVERYONE, 'news', 'desk', 'media', 'members', 'logout']);
});

test('menuFor shows Medya to media, mentor and pm grants without the news items', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [] };
  assert.deepEqual(menuFor({ ...base, grants: ['media'] }).more.map(i => i.id), [...EVERYONE, 'media', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['pm'] }).more.map(i => i.id), [...EVERYONE, 'blockers', 'friday', 'media', 'logout']);
  assert.deepEqual(menuFor({ ...base, grants: ['mentor'] }).more.map(i => i.id), [...EVERYONE, 'media', 'logout']);
});

test('menuFor tab and item paths', () => {
  const menu = menuFor({ id: 'u', displayName: 'A', grants: ['publisher', 'admin'], subteams: [] });
  assert.deepEqual(menu.tabs.map(t => t.path), ['/panel/', '/panel/islerim/', '/panel/takvim/', '/panel/diger/']);
  assert.deepEqual(menu.more.map(i => [i.label, i.path]), [
    ['Duyurular', '/panel/duyurular/'],
    ['Kaynaklar', '/panel/kaynaklar/'],
    ['Haftalık not', '/panel/haftalik/'],
    ['Haberler', '/panel/haberler/'],
    ['Yayın masası', '/panel/yayin/'],
    ['Medya', '/panel/medya/'],
    ['Üyeler', '/panel/uyeler/'],
    ['Çıkış', null],
  ]);
});

test('only pm gets Bekleyen işler; admin alone does not', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [] };
  const item = menuFor({ ...base, grants: ['pm'] }).more.find((i) => i.id === 'blockers');
  assert.deepEqual([item.label, item.path], ['Bekleyen işler', '/panel/bekleyen/']);
  assert.equal(menuFor({ ...base, grants: ['admin'] }).more.some((i) => i.id === 'blockers'), false);
  assert.equal(menuFor(base).more.some((i) => i.id === 'blockers'), false);
});

test('only pm gets Cuma kapanışı; the weekly note is for everyone', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [] };
  const friday = menuFor({ ...base, grants: ['pm'] }).more.find((i) => i.id === 'friday');
  assert.deepEqual([friday.label, friday.path], ['Cuma kapanışı', '/panel/cuma/']);
  for (const grants of [[], ['admin'], ['publisher'], ['author']]) {
    assert.equal(menuFor({ ...base, grants }).more.some((i) => i.id === 'friday'), false);
    assert.equal(menuFor({ ...base, grants }).more.find((i) => i.id === 'weekly').path, '/panel/haftalik/');
  }
});

test('groupMore sections the links, keeps order, skips empty sections and sign-out', () => {
  const base = { id: 'u', displayName: 'A', grants: [], subteams: [] };
  const sum = (grants) => groupMore(menuFor({ ...base, grants }).more).map((g) => [g.label, g.items.map((i) => i.id)]);
  assert.deepEqual(sum([]), [['Ekip çalışması', EVERYONE]]);
  assert.deepEqual(sum(['pm']), [
    ['Ekip çalışması', EVERYONE], ['Yönetim', ['blockers', 'friday']], ['Yayın', ['media']],
  ]);
  assert.deepEqual(sum(['publisher', 'admin']), [
    ['Ekip çalışması', EVERYONE], ['Yönetim', ['members']], ['Yayın', ['news', 'desk', 'media']],
  ]);
  assert.equal(sum(['admin']).flatMap(([, ids]) => ids).includes('logout'), false);
});

test('groupMore keeps the fixed links and paths', () => {
  const groups = groupMore(menuFor({ id: 'u', displayName: 'A', grants: ['pm'], subteams: [] }).more);
  assert.deepEqual(groups[0].items.map((i) => i.path), ['/panel/duyurular/', '/panel/kaynaklar/', '/panel/haftalik/']);
});
