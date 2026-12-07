import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Ctrl keys in a terminal on the Hebrew layout. There the keys carry Hebrew letters (Ctrl+R comes as key "ר" with
 * code KeyR), and the shell must still get the control character: Ctrl+C, D, R, V, L and Z. Fired as the browser
 * fires them on that layout, so this runs on any layout the test machine has. In the app Ctrl+V is a paste
 * (files on the clipboard become paths, text is the browser's own paste), so only the demo checks its byte.
 *
 * Checked by hand with real key presses (SendInput) while the layout was Hebrew for the window and for the
 * terminal's console: the same bytes, reverse search and paste in PowerShell work. Changing the layout is not done
 * here, since it is the user's whole session.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const T = "(tiles.find(t=>t.__heSpy&&t.state!=='dead'&&!t.el.classList.contains('closing'))||(t=>(t.__heSpy=1,t))(newTerm()))";
/** Hebrew-layout letters for the keys: [code, key, byte] */
const KEYS: [string, string, string][] = [
  ['KeyC', 'ב', '\x03'],
  ['KeyD', 'ג', '\x04'],
  ['KeyR', 'ר', '\x12'],
  ['KeyL', 'ך', '\x0c'],
  ['KeyZ', 'ז', '\x1a'],
  ['KeyV', 'ה', '\x16'],
];

async function body(page: Page, errors: string[], w: 'app' | 'demo') {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
  // the terminal records what it would send instead of sending it (without xterm's own replies to the shell's
  // queries: the cursor position, device attributes, focus in and out)
  await js(page, `(t=>{hkShow(t);t.term.clearSelection();t.term.focus();window.__w=[];if(!t.__write)t.__write=t.sess.write;t.sess.write=d=>window.__w.push(d);})(${T})`);
  if (w === 'app') await js(page, "desktop.helm.__clipRead=desktop.helm.clipRead;desktop.helm.clipRead=()=>Promise.resolve({paths:[],cut:false})");
  try {
    // In the app Ctrl+V is the browser's own paste (text) plus Helm's files and pictures: no control character
    for (const [code, key, byte] of KEYS.filter(([c]) => !(w === 'app' && c === 'KeyV'))) {
      for (const k of [key, code.slice(3).toLowerCase()]) {
        await js(page, 'window.__w=[]');
        const prevented = await page.evaluate(
          ([sel, init]) => {
            const ta = (globalThis as any).eval(sel).el.querySelector('.xterm-helper-textarea') as HTMLTextAreaElement;
            const e = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
            ta.dispatchEvent(e);
            return e.defaultPrevented;
          },
          [T, { key: k, code, keyCode: code.charCodeAt(3), which: code.charCodeAt(3), ctrlKey: true }] as const,
        );
        await expect.poll(() => js<string>(page, String.raw`window.__w.join('').replace(/\x1b\[\??[0-9;]*[cRIO]/g,'')`), { message: `${code} as "${k}"` }).toBe(byte);
        // the browser never also types the letter
        expect(prevented, `${code} as "${k}"`).toBe(true);
      }
    }
  } finally {
    if (w === 'app') await js(page, 'desktop.helm.clipRead=desktop.helm.__clipRead');
    await js(page, 'tiles.forEach(t=>{if(t.__write){t.sess.write=t.__write;delete t.__write;}})');
  }
  expect(errors).toEqual([]);
}

test.describe('Ctrl keys on the Hebrew layout (app)', { tag: ['@app', '@hotkeys', '@terminal'] }, () => {
  test('Ctrl+C, D, R, V, L, Z send their control characters with Hebrew letters on the keys', async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Ctrl keys on the Hebrew layout (demo)', { tag: ['@demo', '@hotkeys', '@terminal'] }, () => {
  test('Ctrl+C, D, R, V, L, Z send their control characters with Hebrew letters on the keys', async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
