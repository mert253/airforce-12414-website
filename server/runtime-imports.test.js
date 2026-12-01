// R1: server/lib and server/panel use only Web-standard APIs, so the same code can run on
// an edge runtime. Node built-ins are allowed only in the Node adapter and in tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('server/lib and server/panel import no node: modules outside the adapter', () => {
  const offenders = [];
  for (const dir of ['lib', 'panel']) {
    for (const name of readdirSync(join(root, dir))) {
      if (!name.endsWith('.js') || name.endsWith('.test.js') || name === 'node-adapter.js') continue;
      const source = readFileSync(join(root, dir, name), 'utf8');
      if (/\bfrom\s+['"]node:|import\(\s*['"]node:|require\(\s*['"]node:|process\.env/.test(source)) {
        offenders.push(`${dir}/${name}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
