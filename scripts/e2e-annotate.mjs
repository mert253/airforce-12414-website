// Turns a Playwright JSON report into GitHub Actions annotations: one `::error title=e2e::`
// per failing test (title + first error lines), or a `::notice` summary when all passed.
// Usage: node scripts/e2e-annotate.mjs <report.json>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { escapeAnnotation } from './tap-annotate.mjs';

const MAX_ANNOTATIONS = 10;
const ERROR_LINES = 8;
// Playwright colours its messages; annotations are plain text.
const stripAnsi = (text) => text.replace(/\u001b\[[0-9;]*m/g, '');

function* testsOf(suite, titles = []) {
  const path = suite.title ? [...titles, suite.title] : titles;
  for (const spec of suite.specs || []) {
    for (const item of spec.tests || []) yield { title: [...path, spec.title].join(' › '), test: item };
  }
  for (const child of suite.suites || []) yield* testsOf(child, path);
}

export function e2eAnnotations(report) {
  const failures = [];
  let passed = 0;
  for (const suite of report.suites || []) {
    for (const { title, test } of testsOf(suite)) {
      const results = test.results || [];
      const last = results[results.length - 1];
      if (!last || ['passed', 'skipped'].includes(last.status)) {
        if (last?.status === 'passed') passed += 1;
        continue;
      }
      const message = stripAnsi((last.errors || []).map((error) => error.message || '').join('\n') || last.status);
      const lines = message.split('\n').filter((line) => line.trim() !== '').slice(0, ERROR_LINES);
      failures.push(`${title}\n${lines.join('\n')}`);
    }
  }
  for (const error of report.errors || []) {
    failures.push(stripAnsi(error.message || String(error)).split('\n').slice(0, ERROR_LINES).join('\n'));
  }
  if (!failures.length) return [`::notice title=e2e::${passed} passed`];
  const shown = failures.length > MAX_ANNOTATIONS
    ? [...failures.slice(0, MAX_ANNOTATIONS - 1), `${failures.length - MAX_ANNOTATIONS + 1} more failing`]
    : failures;
  return shown.map((text) => `::error title=e2e::${escapeAnnotation(text)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = process.argv[2];
  let report;
  try {
    report = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    console.log(`::error title=e2e::${escapeAnnotation(`no Playwright report at ${file}: ${error.message}`)}`);
    process.exit(0);
  }
  for (const line of e2eAnnotations(report)) console.log(line);
}
