import test from 'node:test';
import assert from 'node:assert/strict';
import { tapAnnotations, escapeAnnotation } from './tap-annotate.mjs';

test('escapes percent, carriage return and newline for workflow commands', () => {
  assert.equal(escapeAnnotation('100% done\r\nnext'), '100%25 done%0D%0Anext');
});

test('each failing assertion becomes one annotation with its diagnostics', () => {
  const log = [
    'ok 1 - anon reads members',
    'not ok 2 - member reads own row only',
    '# Failed test 2: "member reads own row only"',
    '#         have: 0',
    '#         want: 1',
    'ok 3 - lead helper',
  ].join('\n');
  assert.deepEqual(tapAnnotations(log, 'pgTAP'), [
    '::error title=pgTAP::not ok 2 - member reads own row only%0A# Failed test 2: "member reads own row only"%0A#         have: 0%0A#         want: 1',
  ]);
});

test('psql errors and pg_prove summary lines are reported too', () => {
  const log = [
    'psql:supabase/tests/_helpers.psql:12: ERROR:  type "public.grant_kind" does not exist',
    'supabase/tests/identity.test.sql .. Dubious, test returned 3 (wstat 768, 0x300)',
    'No subtests run',
  ].join('\n');
  assert.deepEqual(tapAnnotations(log, 'pgTAP'), [
    '::error title=pgTAP::psql:supabase/tests/_helpers.psql:12: ERROR:  type "public.grant_kind" does not exist',
    '::error title=pgTAP::supabase/tests/identity.test.sql .. Dubious, test returned 3 (wstat 768, 0x300)',
    '::error title=pgTAP::No subtests run',
  ]);
});

test('falls back to the log tail when nothing recognisable failed', () => {
  const log = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');
  const [only, ...rest] = tapAnnotations(log, 'integration');
  assert.equal(rest.length, 0);
  assert.ok(only.startsWith('::error title=integration::line 21%0A'));
  assert.ok(only.endsWith('line 50'));
});

test('stays within the ten error annotations GitHub keeps per step', () => {
  const log = Array.from({ length: 25 }, (_, i) => `not ok ${i + 1} - case ${i + 1}`).join('\n');
  const out = tapAnnotations(log, 'pgTAP');
  assert.equal(out.length, 10);
  assert.equal(out[8], '::error title=pgTAP::not ok 9 - case 9');
  assert.ok(out[9].startsWith('::error title=pgTAP::16 more: not ok 10 - case 10%0Anot ok 11'));
});

test('node test runner tap output: indented not ok lines and yaml diagnostics', () => {
  const log = [
    '# Subtest: admin opens invitation',
    'not ok 1 - admin opens invitation',
    '  ---',
    '  error: \'expected 201\'',
    '  ...',
    '1..1',
  ].join('\n');
  assert.deepEqual(tapAnnotations(log, 'integration'), [
    "::error title=integration::not ok 1 - admin opens invitation%0A  ---%0A  error: 'expected 201'%0A  ...",
  ]);
});
