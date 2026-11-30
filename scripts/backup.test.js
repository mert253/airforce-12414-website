import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REQUIRED_VARIABLES, REQUIRED_TOOLS, ageArgs, backupFileName, dumpCommands, missingTools,
  missingVariables, redact, tarArgs, walkObjects,
} from './backup.mjs';

test('backup file is named after the Istanbul calendar date', () => {
  assert.equal(backupFileName(new Date('2026-12-06T10:00:00Z')), 'af12414-2026-12-06.tar.age');
  // 22:30 UTC is already the next day in Istanbul (UTC+3).
  assert.equal(backupFileName(new Date('2026-12-06T22:30:00Z')), 'af12414-2026-12-07.tar.age');
});

test('every required variable must be non-empty', () => {
  assert.deepEqual(REQUIRED_VARIABLES, ['SUPABASE_DB_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'BACKUP_AGE_RECIPIENT']);
  assert.deepEqual(missingVariables({ SUPABASE_DB_URL: 'postgres://x', SUPABASE_URL: ' ', SUPABASE_SECRET_KEY: 'k' }),
    ['SUPABASE_URL', 'BACKUP_AGE_RECIPIENT']);
  assert.deepEqual(missingVariables({ SUPABASE_DB_URL: 'a', SUPABASE_URL: 'b', SUPABASE_SECRET_KEY: 'c', BACKUP_AGE_RECIPIENT: 'age1x' }), []);
});

test('missing tools are found with an injected which', async () => {
  assert.deepEqual(REQUIRED_TOOLS, ['supabase', 'tar', 'age']);
  const present = new Set(['tar']);
  assert.deepEqual(await missingTools(REQUIRED_TOOLS, async (name) => present.has(name)), ['supabase', 'age']);
  assert.deepEqual(await missingTools(REQUIRED_TOOLS, async () => true), []);
  // A which that throws counts as missing.
  assert.deepEqual(await missingTools(['age'], async () => { throw new Error('boom'); }), ['age']);
});

test('dump commands: schema of public and app, data only, and the auth data, into the work directory', () => {
  const commands = dumpCommands({ dbUrl: 'postgresql://u:p@h:5432/postgres', dir: 'work/data' });
  assert.deepEqual(commands, [
    { command: 'supabase', args: ['db', 'dump', '--db-url', 'postgresql://u:p@h:5432/postgres', '--schema', 'public,app', '-f', 'work/data/schema.sql'] },
    { command: 'supabase', args: ['db', 'dump', '--db-url', 'postgresql://u:p@h:5432/postgres', '--data-only', '-f', 'work/data/data.sql'] },
    // Members reference auth.users: without auth.users and auth.identities data.sql cannot be restored.
    { command: 'supabase', args: ['db', 'dump', '--db-url', 'postgresql://u:p@h:5432/postgres', '--data-only', '--schema', 'auth', '-f', 'work/data/auth.sql'] },
  ]);
});

test('tar packs a relative folder; age encrypts to the recipient', () => {
  assert.deepEqual(tarArgs('backup.tar.gz', 'data'), ['-czf', 'backup.tar.gz', 'data']);
  assert.deepEqual(ageArgs('age1abc', 'in.tar.gz', 'out.tar.age'), ['-r', 'age1abc', '-o', 'out.tar.age', 'in.tar.gz']);
});

test('walkObjects pages through every folder and returns file paths', async () => {
  const tree = {
    '': [{ name: 'drafts', id: null }, { name: 'a.webp', id: '1' }],
    drafts: [{ name: 'u1', id: null }],
    'drafts/u1': Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.webp`, id: `d${i}` })),
  };
  const calls = [];
  const list = async (prefix, { limit, offset }) => {
    calls.push([prefix, offset]);
    return (tree[prefix] || []).slice(offset, offset + limit);
  };
  const paths = await walkObjects(list, { pageSize: 2 });
  assert.deepEqual(paths.sort(), ['a.webp', 'drafts/u1/f0.webp', 'drafts/u1/f1.webp', 'drafts/u1/f2.webp', 'drafts/u1/f3.webp', 'drafts/u1/f4.webp']);
  assert.deepEqual(calls.filter(([prefix]) => prefix === 'drafts/u1').map(([, offset]) => offset), [0, 2, 4]);
});

test('walkObjects stops on a list error', async () => {
  await assert.rejects(walkObjects(async () => { throw new Error('403'); }), /403/);
});

test('redact hides every secret in a message', () => {
  assert.equal(redact('dump failed: postgresql://u:p@h/db key=sk_1', ['postgresql://u:p@h/db', 'sk_1', '']),
    'dump failed: [gizli] key=[gizli]');
});
