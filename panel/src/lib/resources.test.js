import test from 'node:test';
import assert from 'node:assert/strict';
import { canCheckResource, filterResources, validateResource, resourceKindLabel } from './resources.js';

const list = [
  { id: 'a', title: 'B kaynak', subteam: 'elektrik', pinned: false },
  { id: 'b', title: 'A kaynak', subteam: 'elektrik', pinned: false },
  { id: 'c', title: 'Sabit', subteam: 'mekanik', pinned: true },
  { id: 'd', title: 'Ortak', subteam: null, pinned: false },
];

test('filterResources keeps pinned on top, then by title, and filters by team', () => {
  assert.deepEqual(filterResources(list, '').map((r) => r.id), ['c', 'b', 'a', 'd']);
  assert.deepEqual(filterResources(list, 'elektrik').map((r) => r.id), ['b', 'a']);
  assert.deepEqual(filterResources(list, 'ortak').map((r) => r.id), ['d']);
});

test('validateResource accepts https links only and requires a title', () => {
  assert.deepEqual(validateResource({ title: 'CAD', url: 'https://example.test/x' }), {});
  assert.ok(validateResource({ title: 'CAD', url: 'http://example.test' }).url);
  assert.ok(validateResource({ title: 'CAD', url: 'javascript:alert(1)' }).url);
  assert.ok(validateResource({ title: ' ', url: 'https://example.test' }).title);
});

test('the owner, the subteam lead and pm may mark a resource as checked, other members may not', () => {
  const res = { owner_id: 'o', subteam: 'elektrik' };
  assert.equal(canCheckResource(res, { id: 'o', grants: [], subteams: [] }), true);
  assert.equal(canCheckResource(res, { id: 'x', grants: [], subteams: [{ slug: 'elektrik', isLead: true }] }), true);
  assert.equal(canCheckResource(res, { id: 'x', grants: ['pm'], subteams: [] }), true);
  assert.equal(canCheckResource(res, { id: 'x', grants: [], subteams: [{ slug: 'elektrik', isLead: false }] }), false);
});

test('resourceKindLabel names kinds in Turkish', () => {
  assert.equal(resourceKindLabel('cad'), 'CAD');
  assert.equal(resourceKindLabel(null), 'Diğer');
});
