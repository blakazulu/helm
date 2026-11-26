import { mergeTests } from '@playwright/test';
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
