import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The look (round 90, 012-look.css): mode, style and terminals, each on its own, in Settings > Appearance, in the first
 * run's setup and through Nova AI. Today's look (dark, glass, terminals the same) stays the default.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const look = (page: Page) => js<string>(page, "(({mode,look,term})=>[mode,look,term].join())(document.documentElement.dataset)");
const light = (page: Page, sel: string) =>
  js<boolean>(page, `(()=>{const c=getComputedStyle(document.querySelector('${sel}')).color.match(/[\\d.]+/g).map(Number);return c[0]+c[1]+c[2]<300;})()`);

for (const w of ['app', 'demo'] as const)
  test.describe(`The look (${w})`, { tag: [`@${w}`, '@settings', '@onboarding', '@nova'] }, () => {
    const flow = async (page: Page, errors: string[]) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&tiles.some(t=>t.term)'), { timeout: 30_000 }).toBe(true);
      expect(await look(page)).toBe('dark,glass,dark');
      expect(await light(page, 'body')).toBe(false);

      // Settings: each choice at once, also in the open windows
      await js(page, "(openPrefs(),pfShow('appearance'),1)");
      const seg = (k: string, v: string) => page.locator(`.prefs [data-seg=${k}][data-v=${v}]`);
      await seg('mode', 'light').click();
      await expect(seg('mode', 'light')).toHaveAttribute('aria-pressed', 'true');
      expect(await look(page)).toBe('light,glass,light');
      expect(await light(page, 'body')).toBe(true);
      expect(await light(page, '.tile.k-term')).toBe(true);
      expect(await js(page, "tiles.find(t=>t.term).term.options.minimumContrastRatio")).toBe(4.5);
      await seg('term', 'dark').click();
      expect(await look(page)).toBe('light,glass,dark');
      expect(await light(page, '.tile.k-term')).toBe(false);
      expect(await light(page, '.side')).toBe(true);
      expect(await js(page, "tiles.find(t=>t.term).term.options.minimumContrastRatio")).toBe(1);
      await seg('look', 'flat').click();
      expect(await js(page, "getComputedStyle(document.querySelector('.app')).backgroundImage")).toBe('none');
      expect(await js(page, "document.documentElement.classList.contains('lite')")).toBe(true);
      expect(await js(page, "(({mode,look,term})=>[mode,look,term].join())(store.get('canvas-terminal-settings'))")).toBe('light,flat,dark');
      await js(page, '(closePrefs(true),1)');

      // Nova AI: only what she was asked to change
      expect(await js(page, "NOVA_MAP.appearance.run({mode:'dark'})")).toEqual({ ok: true, mode: 'dark', style: 'flat', terminals: 'dark' });
      expect(await look(page)).toBe('dark,flat,dark');

      // the setup's look step
      expect(await js(page, 'suOpen()')).toBe(true);
      await js(page, "(nwzGo(SU_STEPS.findIndex(s=>s.id==='nova'),0),1)");
      const su = (k: string, v: string) => page.locator(`.nwz.su [data-su=${k}][data-v=${v}]`);
      await su('look', 'glass').click();
      await su('term', 'light').click();
      await expect(su('term', 'light')).toHaveAttribute('aria-pressed', 'true');
      expect(await look(page)).toBe('dark,glass,light');
      await js(page, "(nwzEnd('later'),Object.assign(SET,{mode:'dark',look:'glass',term:'same'}),applySettings(true),1)");
      expect(await look(page)).toBe('dark,glass,dark');
      expect(errors).toEqual([]);
    };
    if (w === 'app') test('mode, style and terminals from Settings, Nova AI and the setup', async ({ app }) => flow(app.page, app.consoleErrors));
    else {
      test('mode, style and terminals from Settings, Nova AI and the setup', async ({ preview }) => flow(preview.page, preview.consoleErrors));
      test('Match Windows follows a change at once', async ({ preview }) => {
        const { page } = preview;
        await page.emulateMedia({ colorScheme: 'dark' });
        await js(page, "(SET.mode='auto',applySettings(false),1)");
        await expect.poll(() => look(page)).toBe('dark,glass,dark');
        await page.emulateMedia({ colorScheme: 'light' });
        await expect.poll(() => look(page)).toBe('light,glass,light');
      });
    }
  });

test.describe('The look: a Claude window (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test('starts with the light settings in a light terminal only', async ({ preview }) => {
    const { page } = preview;
    await js(page, "(SL.path='C:/Nova/settings/window.json',1)");
    const cmd = () => js<string>(page, "slCmd('claude',{id:'pwsh'})");
    expect(await cmd()).toContain('/window.json"');
    await js(page, "(SET.term='light',1)");
    expect(await cmd()).toContain('/window-light.json"');
  });
});
