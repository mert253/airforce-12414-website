// Stub until Task 8: writes an empty published release so the build has a stable input.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '..', '.release');
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, 'news.json'), `${JSON.stringify({ releaseId: 0, articles: [] })}\n`, 'utf8');
console.log('fetch-release: .release/news.json (stub, releaseId 0)');
