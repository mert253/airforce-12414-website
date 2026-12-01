import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_REASON, LIVE_WARNING, VISIBILITY_LABELS, canApproveExternal, draftPath, liveUsages, mediaErrorMessage,
  needsLiveWarning,
  visibilityOptions,
} from './media-rules.js';

const UID = '00000000-0000-4000-8000-000000000001';
const FILE = '11111111-1111-4111-8111-111111111111';

test('draftPath puts uploads under drafts/<uid>/<uuid>.webp|.jpg by mime type', () => {
  assert.equal(draftPath(UID, FILE, 'image/webp'), `drafts/${UID}/${FILE}.webp`);
  assert.equal(draftPath(UID, FILE, 'image/jpeg'), `drafts/${UID}/${FILE}.jpg`);
  assert.throws(() => draftPath(UID, FILE, 'image/png'), /invalid_mime/);
  assert.throws(() => draftPath(UID, FILE), /invalid_mime/);
  assert.throws(() => draftPath('../x', FILE, 'image/webp'), /invalid_path/);
  assert.throws(() => draftPath(UID, 'a/b', 'image/webp'), /invalid_path/);
});

test('visibility labels', () => {
  assert.deepEqual(VISIBILITY_LABELS, {
    team: 'Yalnız ekip',
    review: 'Yayın kontrolünde',
    approved_external: 'Dış yayına onaylı',
  });
});

test('only media, mentor or pm may approve photos for external use', () => {
  assert.equal(canApproveExternal(['publisher']), false);
  assert.equal(canApproveExternal(['author', 'admin']), false);
  for (const grant of ['media', 'mentor', 'pm']) assert.equal(canApproveExternal([grant]), true, grant);
});

test('a publisher sees Dış yayına onaylı disabled with the reason', () => {
  const options = visibilityOptions(['publisher'], 'team');
  assert.deepEqual(options.map((o) => [o.value, o.label, o.disabled]), [
    ['team', 'Yalnız ekip', false],
    ['review', 'Yayın kontrolünde', false],
    ['approved_external', 'Dış yayına onaylı', true],
  ]);
  assert.equal(options[2].reason, CONSENT_REASON);
  assert.equal(CONSENT_REASON, 'Dış yayın onayını medya sorumlusu, mentor veya kaptan verir.');
});

test('a publisher cannot take a photo out of approved_external either', () => {
  const options = visibilityOptions(['publisher'], 'approved_external');
  assert.deepEqual(options.map((o) => o.disabled), [true, true, false]);
});

test('media, mentor and pm get every option', () => {
  for (const grant of ['media', 'mentor', 'pm']) {
    assert.deepEqual(visibilityOptions([grant], 'team').map((o) => o.disabled), [false, false, false], grant);
    assert.deepEqual(visibilityOptions([grant], 'approved_external').map((o) => o.disabled), [false, false, false], grant);
  }
});

test('liveUsages keeps the live rows of one asset', () => {
  const usage = [
    { asset_id: 'a', slug: 'x', lang: 'tr', is_live: true },
    { asset_id: 'a', slug: 'y', lang: 'tr', is_live: false },
    { asset_id: 'b', slug: 'z', lang: 'en', is_live: true },
  ];
  assert.deepEqual(liveUsages(usage, 'a').map((u) => u.slug), ['x']);
});

test('the live warning appears only when an approved photo in a live article loses approval', () => {
  const live = [{ asset_id: 'a', is_live: true }];
  const draft = [{ asset_id: 'a', is_live: false }];
  assert.equal(needsLiveWarning('approved_external', 'review', live), true);
  assert.equal(needsLiveWarning('approved_external', 'team', live), true);
  assert.equal(needsLiveWarning('approved_external', 'review', draft), false);
  assert.equal(needsLiveWarning('review', 'team', live), false);
  assert.equal(needsLiveWarning('approved_external', 'approved_external', live), false);
  assert.equal(LIVE_WARNING, 'Bu görsel yayındaki bir haberde. Haberi görselsiz yeniden yayımlayın ya da yayından kaldırın.');
});

test('mediaErrorMessage turns database errors into Turkish sentences', () => {
  assert.equal(mediaErrorMessage({ code: 'P0001', message: 'consent_role_required' }), CONSENT_REASON);
  assert.equal(mediaErrorMessage({ code: 'P0001', message: 'consent_ref_required' }),
    'Dış yayın onayı için okul onay kaydının referansını yazın.');
  assert.equal(mediaErrorMessage({ code: '42501', message: 'permission denied for table media_assets' }),
    'Bu işlem için yetkiniz yok.');
  assert.equal(mediaErrorMessage({ code: 'XX000', message: 'boom' }), 'Kaydedilemedi. Biraz sonra tekrar deneyin.');
});
