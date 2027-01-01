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
 * (Enter, Escape, F2, Ctrl+V: Nova reads shortcuts by the key's position).
 */
export const typeText = (page: Page, text: string) => page.keyboard.insertText(text);

/**
 * Clicks a window's button in the bar as the user does: one the bar has no room for is a row of its windows button
 * ("3 more", part 315). `tile`: the window, as an expression in the page.
 */
export async function clickBarButton(page: Page, tile: string) {
  const over = await page.evaluate((e) => (globalThis as any).eval(`HUB.overList.indexOf(${e})`), tile) as number;
  if (over >= 0) {
    await page.locator('#hub .hub-over').click();
    await page.locator('.menu .mi').nth(over).click();
    return;
  }
  const i = await page.evaluate((e) => (globalThis as any).eval(`[...strip.querySelectorAll('.items button')].findIndex(b=>b._tile===${e})`), tile) as number;
  await page.locator('#strip .items button').nth(i).click();
}

/**
 * Board room for tests about something else: new windows open at the sizes these tests were written for (terminals
 * and files 800 x 600, instead of the user's 1024 x 768 and 1280 x 1024, which fill a test board), and windows
 * already open shrink to that size where they stand. `new-window-size.spec.ts` checks the real sizes.
 */
export const smallWindows = (page: Page) =>
  page.evaluate(() =>
    (globalThis as any).eval(`Object.assign(WSIZE,{w:800,h:600,fw:800,fh:600});
      for(const t of tiles){const s=newSize(t.kind==='file');if(t.w<=s.w&&t.h<=s.h)continue;
        t.w=Math.min(t.w,s.w);t.h=Math.min(t.h,s.h);t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';t.onFit();}
      clampAll();drawLinks();`),
  );
