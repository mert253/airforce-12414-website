import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInvitationInput } from './invitations.js';
import { parseMemberPatch } from './members.js';
import { HttpError } from '../lib/http.js';

const valid = {
  email: '  Yeni.Uye@Example.TEST ',
  displayName: ' Yeni Üye ',
  subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: false }],
  grants: ['author', 'media'],
};

const badRequest = (fn) => assert.throws(fn, (error) => {
  assert.ok(error instanceof HttpError);
  assert.equal(error.status, 400);
  assert.equal(error.code, 'bad_request');
  return true;
});

test('parseInvitationInput trims and lowercases the email and trims the name', () => {
  assert.deepEqual(parseInvitationInput(valid), {
    email: 'yeni.uye@example.test',
    displayName: 'Yeni Üye',
    subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: false }],
    grants: ['author', 'media'],
  });
});

test('parseInvitationInput rejects malformed input with bad_request', () => {
  const cases = [
    { email: 'not-an-email' },
    { email: 'a@b' },
    { email: 'a b@example.test' },
    { email: 42 },
    { displayName: '' },
    { displayName: '   ' },
    { displayName: 'x'.repeat(81) },
    { subteams: 'mekanik' },
    { subteams: [{ slug: 'muhasebe', isLead: false }] },
    { subteams: [{ slug: 'mekanik', isLead: 'yes' }] },
    { subteams: [{ slug: 'mekanik', isLead: false }, { slug: 'mekanik', isLead: true }] },
    { grants: 'admin' },
    { grants: ['owner'] },
    { grants: ['author', 'author'] },
  ];
  for (const change of cases) badRequest(() => parseInvitationInput({ ...valid, ...change }));
  badRequest(() => parseInvitationInput({ email: valid.email, displayName: valid.displayName }));
});

test('parseInvitationInput accepts empty subteams and grants', () => {
  const parsed = parseInvitationInput({ ...valid, subteams: [], grants: [] });
  assert.deepEqual(parsed.subteams, []);
  assert.deepEqual(parsed.grants, []);
});

const memberId = '00000000-0000-4000-8000-000000000004';

test('parseMemberPatch keeps only the given fields; missing means unchanged', () => {
  assert.deepEqual(parseMemberPatch({ memberId, status: 'inactive' }),
    { memberId, status: 'inactive', grants: null, subteams: null });
  assert.deepEqual(parseMemberPatch({ memberId, grants: [], subteams: [{ slug: 'elektrik', isLead: true }] }),
    { memberId, status: null, grants: [], subteams: [{ slug: 'elektrik', isLead: true }] });
});

test('parseMemberPatch rejects malformed input with bad_request', () => {
  for (const body of [
    {},
    { memberId: 'nope', status: 'active' },
    { memberId },
    { memberId, status: 'deleted' },
    { memberId, grants: ['root'] },
    { memberId, subteams: [{ slug: 'x', isLead: false }] },
  ]) badRequest(() => parseMemberPatch(body));
});
