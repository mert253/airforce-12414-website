import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { errorSummary, firstInvalidId, inviteSummary, onlyChoice, suggestEnd } from './form-helpers.js';

const ids = { title: 'f-title', date: 'f-date', end: 'f-end' };
const order = ['title', 'date', 'end'];

test('focus goes to the first invalid field in screen order, not error-object order', () => {
  assert.equal(firstInvalidId({ end: 'x', date: 'y' }, order, ids), 'f-date');
  assert.equal(firstInvalidId({}, order, ids), null);
  assert.deepEqual(errorSummary({ end: 'e', title: 't' }, order, ids).map((item) => item.id), ['f-title', 'f-end']);
});

test('a single manageable team is preselected', () => {
  assert.equal(onlyChoice([{ slug: 'a' }]), 'a');
  assert.equal(onlyChoice([{ slug: 'a' }, { slug: 'b' }]), '');
  assert.equal(onlyChoice([]), '');
});

test('end time suggestion is one hour later and never wraps past midnight', () => {
  assert.equal(suggestEnd('09:30'), '10:30');
  assert.equal(suggestEnd('22:15'), '23:15');
  assert.equal(suggestEnd('23:00'), '');
  assert.equal(suggestEnd(''), '');
});

test('invite summary names the teams or the whole team', () => {
  const teams = [{ slug: 'a', name: 'Yazılım' }, { slug: 'b', name: 'Mekanik' }];
  assert.equal(inviteSummary([], teams, true), 'Davet edilecek: tüm takım.');
  assert.equal(inviteSummary([], teams, false), 'Henüz ekip seçilmedi.');
  assert.equal(inviteSummary(['a', 'b'], teams, false), 'Davet edilecek: Yazılım, Mekanik.');
});

test('task and meeting forms keep their field ids and wire focus, sections and retry', () => {
  const read = (file) => readFileSync(new URL(`../screens/${file}`, import.meta.url), 'utf8');
  const expected = {
    'task-form.js': ['task-title', 'task-subteam', 'task-owner', 'task-due', 'task-criteria', 'task-waiting-on', 'task-dep-search'],
    'meeting-form.js': ['meeting-title', 'meeting-date', 'meeting-start', 'meeting-end', 'meeting-location', 'meeting-agenda'],
  };
  for (const [file, ids] of Object.entries(expected)) {
    const source = read(file);
    for (const id of ids) assert.ok(source.includes(`'${id}'`) || source.includes(`"${id}"`), `${file} keeps ${id}`);
    for (const part of ['FormSection', 'ErrorSummary', 'LoadError', 'firstInvalidId']) assert.ok(source.includes(part), `${file} uses ${part}`);
    assert.match(source, /type="submit" class="button button-primary"[\s\S]*Vazgeç/, `${file}: primary action precedes cancel`);
  }
});
