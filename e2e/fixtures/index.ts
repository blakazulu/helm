import { mergeTests, type Page } from '@playwright/test';
import { appTest } from './app';
import { previewTest } from './preview';

/**
 * The test function for every spec. Fixtures start only when a test asks for them:
 * - `app`: the Tauri app in sandbox mode (tag the test or describe block `@app`)
 * - `sandbox`: that test file's sandbox folder
 * - `preview`: the demo page in Chromium (tag `@demo`)
 * The `app` and `demo` projects pick tests by tag, so one feature spec can hold both.
 */
export const test = mergeTests(appTest, previewTest);
export { expect } from '@playwright/test';
export { logFiles, sandboxLogs } from './paths';

/**
 * Types `text` into whatever has the focus (a terminal, a field), the same on
 * every keyboard layout. `page.keyboard.type` sends key presses, which in the
 * app came out as Hebrew letters while the user's active layout was Hebrew; this
 * inserts the text itself. Use `keyboard.press` only for keys that are not text
 * (Enter, Escape, F2, Ctrl+V: Helm reads shortcuts by the key's position).
 */
export const typeText = (page: Page, text: string) => page.keyboard.insertText(text);
