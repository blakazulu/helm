import os from 'node:os';
import { defineConfig, devices } from '@playwright/test';

/**
 * Two worlds, picked by tag:
 * - `app`  (`@app`):  the real Tauri app in sandbox mode, driven over the DevTools protocol.
 * - `demo` (`@demo`): the artifact/demo page (`_preview.html`) in Playwright's Chromium.
 * Each depends on a setup project that builds what it needs, so `npm run e2e:demo`
 * does not build the app and `npm run e2e:app` does not need the demo page.
 *
 * App tests run at most APP_WORKERS at a time: each one starts Helm with its WebView2,
 * shells, git and Windows PowerShell helpers. With 12 at once (Playwright's default on
 * 24 logical processors) the machine sat at 100% CPU with a run queue of up to 200 for
 * half a minute, and timing-dependent checks failed somewhere in almost every run. With a
 * quarter of the logical processors the app tests alone stay near 60% CPU; with the demo
 * tests filling the other workers the run queue stays mostly under 40.
 * HELM_E2E_APP_WORKERS overrides it.
 */
const APP_WORKERS = Number(process.env.HELM_E2E_APP_WORKERS) || Math.max(2, Math.floor(os.availableParallelism() / 4));

export default defineConfig({
  testDir: '.',
  // Each project empties its own output folder when it starts: the tests' folder is test-results/e2e,
  // so a test run never deletes the stress results beside it (test-results/stress).
  outputDir: 'test-results/e2e',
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
      workers: APP_WORKERS,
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
      // Stress and soak runs: only with `npm run stress` (see e2e/stress/run.mjs); one at a time.
      name: 'stress',
      testMatch: /stress[\\/].*\.spec\.ts$/,
      grep: /@soak|@flood|@churn|@disk|@search|@failure|@uptime/,
      fullyParallel: false,
      // The stress CSVs and summaries (e2e/test-results/stress) sit beside this folder, so a stress run keeps them.
      outputDir: 'test-results/stress/playwright',
      timeout: 6 * 60 * 60_000,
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
