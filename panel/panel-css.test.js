import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(root, file), 'utf8');
const tokens = css => new Map([...css.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

test('panel brand tokens match the site tokens', () => {
  const site = tokens(read('styles.css'));
  const panel = tokens(read('panel/src/panel.css'));
  for (const name of ['--navy', '--navy-light', '--gold', '--gold-hover', '--silver', '--paper', '--ink', '--muted', '--line', '--focus']) {
    assert.equal(panel.get(name), site.get(name), name);
  }
});

test('panel fonts come from the site font files and touch targets are at least 44px', () => {
  const css = read('panel/src/panel.css');
  for (const [, url] of css.matchAll(/url\(([^)]+)\)/g)) assert.match(url, /^\/assets\/fonts\/[^/]+\.woff2$/);
  assert.match(css, /--touch-min:\s*44px/);
  assert.match(css, /min-height:\s*var\(--touch-min\)/);
});
