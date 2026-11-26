import { test as setup } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { REPO, cargo } from '../fixtures/paths';

// Builds the debug app once per run (Tauri's beforeBuildCommand also rebuilds dist/index.html).
// e2e/tauri.e2e.json adds a test-only capability (resizing the window from the page) on top of
// the app's own config; the shipped app never gets it.
setup('build the app', () => {
  execFileSync(cargo(), ['tauri', 'build', '--debug', '--no-bundle', '--config', path.join('e2e', 'tauri.e2e.json')], {
    cwd: REPO,
    stdio: 'inherit',
  });
});
