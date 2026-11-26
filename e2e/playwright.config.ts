import { defineConfig, devices } from '@playwright/test';

/**
 * Two worlds, picked by tag:
 * - `app`  (`@app`):  the real Tauri app in sandbox mode, driven over the DevTools protocol.
 * - `demo` (`@demo`): the artifact/demo page (`_preview.html`) in Playwright's Chromium.
 * Each depends on a setup project that builds what it needs, so `npm run e2e:demo`
 * does not build the app and `npm run e2e:app` does not need the demo page.
 */
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  projects: [
    { name: 'build-app', testMatch: /setup[\\/]app\.setup\.ts$/, timeout: 20 * 60_000 },
    { name: 'build-demo', testMatch: /setup[\\/]demo\.setup\.ts$/, timeout: 2 * 60_000 },
    {
      name: 'app',
      testMatch: /tests[\\/].*\.spec\.ts$/,
      grep: /@app/,
      dependencies: ['build-app'],
    },
    {
      // Measurements, not checks: only with `npm run e2e:perf` (see e2e/perf/perf.spec.ts).
      name: 'perf',
      testMatch: /perf[\\/].*\.spec\.ts$/,
      // HELM_E2E_EXE names a ready build (a release one, for real numbers); otherwise the debug test build
      dependencies: process.env.HELM_E2E_EXE ? [] : ['build-app'],
      grep: /@perf/,
      timeout: 15 * 60_000,
    },
    {
      name: 'demo',
      testMatch: /tests[\\/].*\.spec\.ts$/,
      grep: /@demo/,
      dependencies: ['build-demo'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, screenshot: 'only-on-failure' },
    },
  ],
});
