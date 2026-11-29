import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBuild } from './check-build.mjs';

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'check-build-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

test('a clean build passes and panel pages may load panel code', (t) => {
  const dir = fixture({
    'index.html': '<script type="module" src="/assets/site.js"></script>',
    'assets/site.js': 'console.log("site")',
    'panel/index.html': '<script type="module" src="/assets/panel.js"></script>',
    'assets/panel.js': 'import"preact";createClient("supabase")',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(checkBuild(dir), []);
});

test('a public page loading panel code, directly or via an import, fails', (t) => {
  const dir = fixture({
    'index.html': '<script type="module" src="/assets/site.js"></script>',
    'assets/site.js': 'import{a}from"./shared.js";',
    'assets/shared.js': 'export const a="preact"',
    'takim/index.html': '<script src="/assets/direct.js"></script>',
    'assets/direct.js': 'supabase.auth',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const problems = checkBuild(dir).join('\n');
  assert.match(problems, /index\.html loads assets[\\/]shared\.js containing preact/);
  assert.match(problems, /takim[\\/]index\.html loads assets[\\/]direct\.js containing supabase/);
});

test('a public page sharing a chunk with the panel fails, except the modulepreload polyfill', (t) => {
  const dir = fixture({
    'index.html': '<script type="module" src="/assets/site.js"></script><link rel="modulepreload" href="/assets/modulepreload-polyfill-a1.js">',
    'assets/site.js': 'import"./vendor.js";',
    'assets/vendor.js': 'var e,t;function v(e,t){}',
    'assets/modulepreload-polyfill-a1.js': '(function(){})()',
    'panel/index.html': '<script type="module" src="/assets/panel.js"></script><link rel="modulepreload" href="/assets/modulepreload-polyfill-a1.js">',
    'assets/panel.js': 'import"./vendor.js";',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const problems = checkBuild(dir);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /index\.html loads panel script assets[\\/]vendor\.js/);
});

test('the draft marker anywhere in dist fails', (t) => {
  const dir = fixture({ 'index.html': '<p>ok</p>', 'gunluk/x/index.html': 'DRAFT_MARKER_DO_NOT_SHIP' });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.match(checkBuild(dir).join('\n'), /gunluk[\\/]x[\\/]index\.html contains DRAFT_MARKER_DO_NOT_SHIP/);
});
