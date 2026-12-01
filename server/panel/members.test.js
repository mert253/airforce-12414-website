import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMemberPatch } from './members.js';
import { parsePasswordChange } from './member-password.js';
import { parseNewMember } from '../lib/member-input.js';
import { HttpError } from '../lib/http.js';

const valid = {
  email: '  Yeni.Uye@Example.TEST ',
  displayName: ' Yeni Üye ',
  subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: false }],
  grants: ['author', 'media'],
  password: 'uzun-bir-sifre-1',
};

const badRequest = (fn) => assert.throws(fn, (error) => {
  assert.ok(error instanceof HttpError);
  assert.equal(error.status, 400);
  assert.equal(error.code, 'bad_request');
  return true;
});

test('parseNewMember trims and lowercases the email and trims the name', () => {
  assert.deepEqual(parseNewMember(valid), {
    email: 'yeni.uye@example.test',
    displayName: 'Yeni Üye',
    subteams: [{ slug: 'mekanik', isLead: true }, { slug: 'yazilim', isLead: false }],
    grants: ['author', 'media'],
    password: 'uzun-bir-sifre-1',
  });
});

test('parseNewMember rejects malformed input with bad_request', () => {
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
  for (const change of cases) badRequest(() => parseNewMember({ ...valid, ...change }));
  badRequest(() => parseNewMember({ email: valid.email, displayName: valid.displayName }));
});

test('parseNewMember accepts empty subteams and grants', () => {
  const parsed = parseNewMember({ ...valid, subteams: [], grants: [] });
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

const rejects = (fn, code) => assert.throws(fn, (error) => error instanceof HttpError && error.status === 400 && error.code === code);

test('parseNewMember needs a password of 10 to 72 bytes', () => {
  badRequest(() => parseNewMember({ ...valid, password: undefined }));
  rejects(() => parseNewMember({ ...valid, password: 'kisa-sifre' .slice(0, 9) }), 'password_too_short');
  rejects(() => parseNewMember({ ...valid, password: 'ş'.repeat(37) }), 'password_too_long');
  assert.equal(parseNewMember({ ...valid, password: '0123456789' }).password, '0123456789');
});

test('parsePasswordChange checks the member id and the password', () => {
  assert.deepEqual(parsePasswordChange({ memberId: memberId.toUpperCase(), password: 'uzun-bir-sifre-1' }),
    { memberId, password: 'uzun-bir-sifre-1' });
  badRequest(() => parsePasswordChange({ memberId: 'nope', password: 'uzun-bir-sifre-1' }));
  rejects(() => parsePasswordChange({ memberId, password: 'kisa' }), 'password_too_short');
});
