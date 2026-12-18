import test from 'node:test';
import assert from 'node:assert/strict';
import { serverEnv } from './env.js';
import { HttpError } from './http.js';

const full = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'pub-fake',
  SUPABASE_SECRET_KEY: 'secret-fake',
  PUBLIC_SITE_URL: 'http://127.0.0.1:4173/',
};

test('serverEnv maps the variables and trims the site URL slash', () => {
  assert.deepEqual(serverEnv({ ...full, DEPLOY_HOOK_URL: 'https://hook.example.test/x' }), {
    supabaseUrl: 'http://127.0.0.1:54321',
    publishableKey: 'pub-fake',
    secretKey: 'secret-fake',
    deployHookUrl: 'https://hook.example.test/x',
    publicSiteUrl: 'http://127.0.0.1:4173',
  });
});

test('serverEnv treats DEPLOY_HOOK_URL as optional', () => {
  assert.equal(serverEnv(full).deployHookUrl, null);
});

test('serverEnv throws server_misconfigured without leaking values', () => {
  for (const name of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'PUBLIC_SITE_URL']) {
    const env = { ...full, [name]: '' };
    assert.throws(() => serverEnv(env), (error) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 500);
      assert.equal(error.code, 'server_misconfigured');
      assert.ok(!error.message.includes('secret-fake') && !error.message.includes('pub-fake'));
      return true;
    }, name);
  }
  assert.throws(() => serverEnv(undefined), HttpError);
});
