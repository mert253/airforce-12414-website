// Panel end-to-end tests. They need a running local Supabase (`supabase start`) and its
// keys in the environment (SUPABASE_*, VITE_SUPABASE_*); CI provides both.
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: '.',
  outputDir: '.results/artifacts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci
    ? [['list'], ['github'], ['json', { outputFile: '.results/report.json' }]]
    : [['list'], ['json', { outputFile: '.results/report.json' }]],
  use: {
    baseURL,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    cwd: resolve(import.meta.dirname, '..'),
    url: `${baseURL}/panel/`, // static panel shell; deep links need an HTML Accept header
    // The publish tests' live site (4174) and build hook (4175) run inside the test process,
    // see startLiveSite() and fakeDeployHook() in helpers.js.
    env: {
      PUBLIC_SITE_URL: 'http://127.0.0.1:4174',
      DEPLOY_HOOK_URL: 'http://127.0.0.1:4175/',
    },
    reuseExistingServer: !ci,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
