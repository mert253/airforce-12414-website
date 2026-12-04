import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ackProgress, announcementAudience, audienceSummary, canAuthorAnnouncements, defaultEnds, validateAnnouncement,
} from './announcements.js';

test('audience summary: empty means whole team only when allowed', () => {
  const teams = [{ slug: 'elektrik', name: 'Elektrik' }];
  assert.equal(audienceSummary([], teams, true), 'Duyuruyu görecekler: tüm takım.');
  assert.equal(audienceSummary([], teams, false), 'Henüz ekip seçilmedi.');
  assert.equal(audienceSummary(['elektrik'], teams, true), 'Duyuruyu görecekler: Elektrik.');
});

test('announcement bodies keep line breaks on both surfaces', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(read('../panel.css'), /\.announcement-body\s*\{\s*white-space:\s*pre-line/);
  for (const file of ['../screens/home.js', '../screens/announcements.js']) {
    assert.match(read(file), /card-text announcement-body">\$\{item\.body\}/);
  }
});

const member = (grants = [], subteams = []) => ({ id: 'u', grants, subteams });
const lead = (slug) => ({ slug, isLead: true });

test('only leads, pm and admin author announcements', () => {
  assert.equal(canAuthorAnnouncements(member()), false);
  assert.equal(canAuthorAnnouncements(member([], [{ slug: 'elektrik', isLead: false }])), false);
  assert.equal(canAuthorAnnouncements(member([], [lead('elektrik')])), true);
  assert.equal(canAuthorAnnouncements(member(['pm'])), true);
  assert.equal(canAuthorAnnouncements(member(['admin'])), true);
});

test('a lead may only target subteams they lead; whole team needs pm or admin', () => {
  const teams = [{ slug: 'elektrik', name: 'Elektrik' }, { slug: 'mekanik', name: 'Mekanik' }];
  const l = member([], [lead('elektrik')]);
  assert.deepEqual(announcementAudience(l, teams).teams.map((t) => t.slug), ['elektrik']);
  assert.equal(announcementAudience(l, teams).wholeTeam, false);
  assert.equal(announcementAudience(member(['pm']), teams).teams.length, 2);
  assert.equal(announcementAudience(member(['pm']), teams).wholeTeam, true);
});

test('defaultEnds is seven days after the start date', () => {
  assert.equal(defaultEnds('2027-01-13'), '2027-01-20');
  assert.equal(defaultEnds('2027-01-28'), '2027-02-04');
});

test('validateAnnouncement needs text and an end after the start; a lead needs a team', () => {
  const ok = { body: 'Toplantı salonu değişti', subteams: ['elektrik'], startDate: '2027-01-13', endDate: '2027-01-20' };
  assert.deepEqual(validateAnnouncement(ok, member([], [lead('elektrik')])), {});
  assert.ok(validateAnnouncement({ ...ok, body: '  ' }, member(['pm'])).body);
  assert.ok(validateAnnouncement({ ...ok, endDate: '' }, member(['pm'])).endDate);
  assert.ok(validateAnnouncement({ ...ok, endDate: '2027-01-13' }, member(['pm'])).endDate);
  assert.ok(validateAnnouncement({ ...ok, subteams: [] }, member([], [lead('elektrik')])).subteams);
  assert.deepEqual(validateAnnouncement({ ...ok, subteams: [] }, member(['pm'])), {});
  assert.ok(validateAnnouncement({ ...ok, subteams: ['mekanik'] }, member([], [lead('elektrik')])).subteams);
});

test('ackProgress counts readers among the audience and names who has not read', () => {
  const directory = [
    { id: 'a', display_name: 'Ayşe', subteams: [{ slug: 'elektrik' }] },
    { id: 'b', display_name: 'Berk', subteams: [{ slug: 'elektrik' }] },
    { id: 'c', display_name: 'Can', subteams: [{ slug: 'mekanik' }] },
  ];
  const acks = [{ member_id: 'a' }, { member_id: 'c' }];
  const scoped = ackProgress({ subteams: ['elektrik'] }, directory, acks);
  assert.deepEqual({ total: scoped.total, read: scoped.read }, { total: 2, read: 1 });
  assert.deepEqual(scoped.unreadNames, ['Berk']);
  assert.deepEqual(scoped.readNames, ['Ayşe']);
  const all = ackProgress({ subteams: [] }, directory, acks);
  assert.deepEqual({ total: all.total, read: all.read }, { total: 3, read: 2 });
});
