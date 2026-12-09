import { test as setup } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { REPO } from '../fixtures/paths';

// Builds _preview.html from the page (page/, stitched) once per run.
setup('build the demo page', () => {
  execFileSync(
    'pwsh',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(REPO, 'tools', 'preview.ps1')],
    { cwd: REPO, stdio: 'inherit' },
  );
});
