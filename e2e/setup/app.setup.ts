import { test as setup } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, cargo } from '../fixtures/paths';

const OVERLAY = path.join('e2e', 'tauri.e2e.json');

/**
 * The overlay replaces the app's `windows` list as a whole (Tauri merges the
 * two configs, and lists are not merged), so its window must stay the app's
 * own window (created hidden, as `visible: false` says) with only `focus: false` (test windows never take the focus,
 * see never_take_focus in e2e.rs) and `additionalBrowserArgs` added. That carries the DevTools
 * port (0 = any free one, read from DevToolsActivePort) and keeps the window drawing while covered: WebView2 158
 * ignores the WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS variable the tests used before.
 */
function checkOverlayWindow() {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
  const app = read(path.join('src-tauri', 'tauri.conf.json')).app.windows;
  const test = read(OVERLAY).app.windows;
  const { additionalBrowserArgs: _args, focus, ...rest } = test?.[0] ?? {};
  if (test?.length !== 1 || app?.length !== 1 || rest.visible !== false || focus !== false || !isDeepStrictEqual(rest, app[0]))
    throw new Error(
      `${OVERLAY}: its "windows" must be src-tauri/tauri.conf.json's window ("visible": false too) plus "focus": false and additionalBrowserArgs. Copy the window again.`,
    );
}

// Builds the debug app once per run (Tauri's beforeBuildCommand also rebuilds dist/index.html).
// e2e/tauri.e2e.json goes on top of the app's own config: a test-only capability (resizing the
// window from the page) and the window created hidden, so sandbox mode shows it on the test
// screen (src-tauri/src/e2e.rs, place_window). The shipped app never gets either.
setup('build the app', () => {
  checkOverlayWindow();
  execFileSync(cargo(), ['tauri', 'build', '--debug', '--no-bundle', '--config', OVERLAY], {
    cwd: REPO,
    stdio: 'inherit',
  });
});
