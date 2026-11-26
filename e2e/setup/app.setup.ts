import { test as setup } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { REPO, cargo } from '../fixtures/paths';

// Builds the debug app once per run (Tauri's beforeBuildCommand also rebuilds dist/index.html).
setup('build the app', () => {
  execFileSync(cargo(), ['tauri', 'build', '--debug', '--no-bundle'], { cwd: REPO, stdio: 'inherit' });
});
