import test from 'node:test';
import assert from 'node:assert/strict';
import { MFA_ERRORS, factorIsStale, groupSecret, mfaErrorMessage, mfaState, parseCode, qrImage } from './mfa.js';

test('parseCode accepts six digits with spaces and nothing else', () => {
  assert.equal(parseCode(' 012 345 '), '012345');
  for (const bad of ['', '12345', '1234567', '12a456', null, undefined, '١٢٣٤٥٦']) assert.equal(parseCode(bad), null);
});

test('mfaErrorMessage tells a wrong code from a connection problem', () => {
  assert.equal(mfaErrorMessage(null), null);
  assert.equal(mfaErrorMessage({ code: 'mfa_verification_failed' }), MFA_ERRORS.invalid);
  assert.equal(mfaErrorMessage({ status: 429 }), MFA_ERRORS.tooMany);
  assert.equal(mfaErrorMessage({ message: 'fetch failed' }), MFA_ERRORS.other);
});

test('mfaState: a verified factor asks for a code, otherwise setup', () => {
  assert.deepEqual(mfaState({ totp: [{ id: 'f1' }], all: [{ id: 'f1' }] }), { status: 'mfa_code', profile: null, factorId: 'f1' });
  assert.deepEqual(mfaState({ totp: [], all: [{ id: 'f2', status: 'unverified' }] }), { status: 'mfa_setup', profile: null });
});

test('factorIsStale', () => {
  assert.equal(factorIsStale({ code: 'mfa_factor_not_found' }), true);
  assert.equal(factorIsStale({ code: 'insufficient_aal' }), true);
  assert.equal(factorIsStale({ code: 'mfa_verification_failed' }), false);
  assert.equal(factorIsStale(null), false);
});

test('qrImage escapes the SVG; groupSecret adds spaces', () => {
  const url = qrImage('data:image/svg+xml;utf-8,<svg fill="#000"/>');
  assert.ok(!url.slice(url.indexOf(',')).includes('#'));
  assert.equal(decodeURIComponent(url.slice(url.indexOf(',') + 1)), '<svg fill="#000"/>');
  assert.equal(groupSecret('ABCDEFGHIJ'), 'ABCD EFGH IJ');
});
