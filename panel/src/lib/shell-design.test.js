// Source-level checks for the auth and shell design choices. Real layout is checked by the
// browser (e2e) suite in CI; these keep the markup and CSS decisions from being undone quietly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingFields } from './auth-errors.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../panel.css');
const bottomNav = read('../components/bottom-nav.js');
const authLayout = read('../components/auth-layout.js');
const login = read('../screens/login.js');
const field = read('../components/field.js');
const app = read('../app.js');

test('missingFields names each empty field and accepts filled ones', () => {
  assert.equal(missingFields('  ', '').email, 'E-posta adresinizi yazın.');
  assert.equal(missingFields('', '').password, 'Şifrenizi yazın.');
  assert.deepEqual(missingFields('a@b.co', 'x'), { email: undefined, password: undefined });
});

test('auth layout keeps the main landmark, the focusable h1 and a team identity header', () => {
  assert.match(authLayout, /<main class="auth-screen" id="main">/);
  assert.match(authLayout, /<h1 class="auth-title" tabindex="-1">/);
  assert.match(authLayout, /A\.I\.R FORCE/);
  assert.match(authLayout, /12414/);
});

test('login keeps its fields, autocomplete hints and label text', () => {
  assert.match(login, /id="login-email" label="E-posta" type="email" autocomplete="email" required/);
  assert.match(login, /PasswordField\} id="login-password" label="Şifre" autocomplete="current-password" required/);
  assert.match(login, /Giriş yap/);
  assert.match(login, /noValidate/);
});

test('password toggle is a real button, named by its visible text, tied to the input', () => {
  assert.match(field, /type="button" class="field-password-toggle" aria-controls=\$\{id\}/);
  assert.match(field, /'Şifreyi gizle' : 'Şifreyi göster'/);
  assert.match(field, /type=\$\{shown \? 'text' : 'password'\}/);
});

test('bottom tabs keep their labels and hide the icons from assistive tech', () => {
  assert.match(bottomNav, /class="bottom-nav-icon"[^>]*aria-hidden="true"[^>]*focusable="false"/);
  assert.match(bottomNav, /<span class="bottom-nav-label">\$\{tab\.label\}<\/span>/);
  assert.match(bottomNav, /aria-label="Alt menü"/);
  assert.match(bottomNav, /aria-label="Panel menüsü"/);
});

test('shell css: 44px tab targets, safe areas, long labels clipped, current tab stays high-contrast', () => {
  assert.match(css, /--touch-min: 44px/);
  assert.match(css, /--bottom-nav-height: (\d+)px/);
  assert.ok(Number(css.match(/--bottom-nav-height: (\d+)px/)[1]) >= 44);
  assert.match(css, /\.bottom-nav\s*\{[^}]*padding-bottom: env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.panel-topbar\s*\{[^}]*env\(safe-area-inset-top\)/);
  assert.match(css, /\.bottom-nav-label\s*\{[^}]*text-overflow: ellipsis/);
  assert.match(css, /\.bottom-nav-link\[aria-current="page"\]\s*\{[^}]*color: var\(--gold\)/);
});

test('top bar carries the brand and inbox on mobile; the sidebar keeps navigation on desktop', () => {
  assert.match(app, /class="panel-topbar-brand" href="\/panel\/"/);
  assert.match(app, /href="\/panel\/gelen\/" aria-label=/);
  assert.match(app, /<aside class="panel-sidebar">/);
  assert.match(css, /\.bottom-nav \{ display: none; \}/);
  assert.match(css, /\.panel-topbar-brand \{ display: none; \}/);
});
