import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eAnnotations } from './e2e-annotate.mjs';

const report = (tests, errors = []) => ({
  suites: [{ title: 'login.spec.js', specs: tests.map(([title, status, message]) => ({
    title,
    tests: [{ results: [{ status, errors: message ? [{ message }] : [] }] }],
  })) }],
  errors,
});

test('a green run gives one notice with the pass count', () => {
  assert.deepEqual(e2eAnnotations(report([['a', 'passed'], ['b', 'passed'], ['c', 'skipped']])), ['::notice title=e2e::2 passed']);
});

test('each failing test becomes an error with its title and first error lines, without colours', () => {
  const message = '\u001b[31mError: expect(locator).toBeVisible() failed\u001b[39m\n\nLocator: heading\n1\n2\n3\n4\n5\n6\n7';
  assert.deepEqual(e2eAnnotations(report([['ok', 'passed'], ['login', 'failed', message], ['slow', 'timedOut']])), [
    '::error title=e2e::login.spec.js › login%0AError: expect(locator).toBeVisible() failed%0ALocator: heading%0A1%0A2%0A3%0A4%0A5%0A6',
    '::error title=e2e::login.spec.js › slow%0AtimedOut',
  ]);
});

test('global errors such as a failed web server are reported too', () => {
  assert.deepEqual(e2eAnnotations(report([], [{ message: 'Error: Process from config.webServer exited early.' }])), [
    '::error title=e2e::Error: Process from config.webServer exited early.',
  ]);
});
