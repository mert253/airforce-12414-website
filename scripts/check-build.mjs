// Build guard: the public site must not ship panel code, and no draft content may reach dist/.
// Usage: npm run check:build  (after npm run build)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const FORBIDDEN_IN_PUBLIC_JS = ['supabase', 'preact'];
const DRAFT_MARKER = 'DRAFT_MARKER_DO_NOT_SHIP';
// Vite's tiny modulepreload polyfill is the one chunk the site and panel may share.
const SHARED_OK = /^modulepreload-polyfill-[\w-]+\.js$/;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

// Script files a public page loads: <script src>, <link rel="modulepreload">, and their static imports.
function loadedScripts(distDir, htmlFile, html) {
  const found = new Set();
  const queue = [];
  const add = (specifier, fromFile) => {
    if (!specifier || /^(?:[a-z]+:)?\/\//i.test(specifier) || specifier.startsWith('data:')) return;
    const clean = specifier.split(/[?#]/)[0];
    const file = clean.startsWith('/') ? join(distDir, clean) : resolve(dirname(fromFile), clean);
    if (!found.has(file)) { found.add(file); queue.push(file); }
  };
  for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) add(src, htmlFile);
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (/\brel=["']modulepreload["']/i.test(tag)) add(/\bhref=["']([^"']+)["']/i.exec(tag)?.[1], htmlFile);
  }
  while (queue.length) {
    const file = queue.shift();
    if (!existsSync(file)) continue;
    const code = readFileSync(file, 'utf8');
    for (const [, spec] of code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) add(spec, file);
  }
  return [...found];
}

export function checkBuild(distDir) {
  const problems = [];
  if (!existsSync(distDir)) return [`${distDir} does not exist; run npm run build first`];
  const panelDir = join(distDir, 'panel') + sep;
  const files = walk(distDir);
  const htmlFiles = files.filter(file => file.endsWith('.html'));
  // Minified Preact does not contain the word "preact", so also refuse any chunk shared with the panel.
  const panelScripts = new Set(htmlFiles.filter(file => file.startsWith(panelDir))
    .flatMap(file => loadedScripts(distDir, file, readFileSync(file, 'utf8')))
    .filter(file => !SHARED_OK.test(basename(file))));
  for (const htmlFile of htmlFiles.filter(file => !file.startsWith(panelDir))) {
    const html = readFileSync(htmlFile, 'utf8');
    for (const script of loadedScripts(distDir, htmlFile, html)) {
      if (!existsSync(script)) continue;
      const code = readFileSync(script, 'utf8');
      const hits = FORBIDDEN_IN_PUBLIC_JS.filter(word => code.includes(word));
      if (hits.length) problems.push(`${relative(distDir, htmlFile)} loads ${relative(distDir, script)} containing ${hits.join(', ')}`);
      if (panelScripts.has(script)) problems.push(`${relative(distDir, htmlFile)} loads panel script ${relative(distDir, script)}`);
    }
  }
  for (const file of files) {
    if (readFileSync(file).includes(DRAFT_MARKER)) problems.push(`${relative(distDir, file)} contains ${DRAFT_MARKER}`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const problems = checkBuild(resolve(import.meta.dirname, '..', 'dist'));
  if (problems.length) {
    for (const problem of problems) console.error(`check:build: ${problem}`);
    process.exit(1);
  }
  console.log('ok');
}
