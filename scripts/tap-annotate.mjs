// Turns failing TAP output (pg_prove / `supabase test db`, `node --test --test-reporter=tap`)
// into GitHub Actions `::error` annotations, so CI failures can be read from the public
// check-run annotations API without access to the raw logs.
// Usage: node scripts/tap-annotate.mjs <title> <log-file>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MAX_ANNOTATIONS = 10; // GitHub keeps at most 10 error annotations per step.
const TAIL_LINES = 30;
const MAX_MESSAGE = 4000;
const assertion = /^\s*(not )?ok \d+/;
const failing = /^\s*not ok \d+/;
const subtest = /^\s*# Subtest:/;
const summary = /ERROR:|FATAL:|^psql:|Dubious|No subtests run|No plan found|Parse errors|Bad plan|Looks like you|Failed \d+\/\d+|Result: FAIL/;

export function escapeAnnotation(text) {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function blocksOf(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (failing.test(line)) {
      const block = [line.trim()];
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (assertion.test(next) || subtest.test(next) || !/^(\s|#)/.test(next) || next.trim() === '') break;
        block.push(next.trimEnd());
        i += 1;
      }
      blocks.push(block.join('\n'));
    } else if (summary.test(line)) {
      blocks.push(line.trim());
    }
  }
  return blocks;
}

export function tapAnnotations(log, title) {
  const lines = log.replaceAll('\r\n', '\n').split('\n');
  let blocks = blocksOf(lines);
  if (!blocks.length) blocks = [lines.filter((line) => line.trim() !== '').slice(-TAIL_LINES).join('\n')];
  if (blocks.length > MAX_ANNOTATIONS) {
    const rest = blocks.slice(MAX_ANNOTATIONS - 1);
    blocks = [...blocks.slice(0, MAX_ANNOTATIONS - 1), `${rest.length} more: ${rest.join('\n')}`];
  }
  return blocks.map((block) => `::error title=${title}::${escapeAnnotation(block.slice(0, MAX_MESSAGE))}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [title, file] = process.argv.slice(2);
  if (!title || !file) {
    console.error('usage: node scripts/tap-annotate.mjs <title> <log-file>');
    process.exit(2);
  }
  let log = '';
  try {
    log = readFileSync(file, 'utf8');
  } catch (error) {
    log = `could not read ${file}: ${error.message}`;
  }
  for (const annotation of tapAnnotations(log || '(empty log)', title)) console.log(annotation);
}
