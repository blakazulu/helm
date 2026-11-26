import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The repository root (this file is e2e/fixtures/paths.ts). */
export const REPO = path.resolve(__dirname, '..', '..');
/**
 * The debug build of the app that `cargo tauri build --debug --no-bundle --config e2e/tauri.e2e.json` makes (with the test-only capability).
 * `HELM_E2E_EXE` points the tests at another build of the app instead (the performance run uses a release build).
 */
export const APP_EXE = process.env.HELM_E2E_EXE || path.join(REPO, 'src-tauri', 'target', 'debug', 'helm.exe');
/** The demo page that tools/preview.ps1 builds. */
export const PREVIEW_HTML = path.join(REPO, '_preview.html');

/** cargo from PATH, or from the default rustup folder when PATH does not have it. */
export function cargo(): string {
  const local = path.join(os.homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  return fs.existsSync(local) ? local : 'cargo';
}

/** Where the app keeps its sandbox data (settings, logs, WebView2 profile) under the sandbox root. */
export const sandboxData = (root: string) => path.join(root, '.helm-e2e');
export const sandboxLogs = (root: string) => path.join(sandboxData(root), 'logs');

/** The Helm log files in a folder, oldest name first. */
export function logFiles(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => /^helm-\d{4}-\d{2}-\d{2}(\.\d+)?\.log$/.test(n))
      .sort()
      .map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}
