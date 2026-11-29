import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
for (const f of ['bakim.html', 'bakim.css', 'favicon.ico']) cpSync(f, `dist/${f}`);
cpSync('assets', 'dist/assets', { recursive: true });
