import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { REPO } from '../fixtures/paths';
import { pageSource } from '../fixtures/page';
import { expect, test } from '../fixtures';

/** Gives the first terminal the keys with a real click on a blank spot (its bottom row, right of the middle): the middle
 *  can be a path link in the demo's output, whose menu would take the focus. */
async function clickTerm(page: Page, sel = 'section.tile .xterm') {
  const box = (await page.locator(sel).first().boundingBox())!;
  await page.locator(sel).first().click({ position: { x: Math.round(box.width * 0.62), y: Math.round(box.height - 6) } });
}

/**
 * The top bar and the Settings sheet (round 6, variant 2 "System Settings sheet").
 * App: the top bar reads Fleet icon, "Nova", ADMIN (only when elevated), then
 * Settings and Keyboard shortcuts, with the window buttons on the right; the two
 * new buttons are never a drag region. The sidebar has no gear in the app; the
 * demo keeps Settings and Keyboard shortcuts in the sidebar header.
 * Both worlds: the sheet opens from its buttons, Ctrl+, and Ctrl+/, switches
 * sections, closes with Escape and the dimmed board, every setting applies at once
 * and survives a reload, and the shortcuts list is searchable and drawn from the
 * one KEYS table whose ids the key handlers name in "keys:" comments.
 *
 * No test types into a terminal or depends on the keyboard layout: keys go by
 * their code (Control+Comma, Control+Slash) and text goes in with fill().
 */

type World = 'app' | 'demo';
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const win = (page: Page, what: 'isMaximized') => page.evaluate((w) => (window as any).__TAURI__.window.getCurrentWindow()[w](), what);

/** Whether this test run itself is elevated (the app then inherits it). */
function runnerElevated(): boolean {
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/** Every id named by a "keys:" comment in the page (the handlers' side of the table). */
function handlerIds(): string[] {
  const src = pageSource();
  const ids = new Set<string>();
  for (const m of src.matchAll(/keys:((?:\s+[a-z]+\.[a-z0-9-]+)+)/g)) for (const id of m[1].trim().split(/\s+/)) ids.add(id);
  return [...ids].sort();
}

const sheet = (page: Page) => page.locator('.prefs');
const settingsBtn = (w: World) => (w === 'app' ? '#tb-set' : '#set-btn');
const keysBtn = (w: World) => (w === 'app' ? '#tb-keys' : '#keys-btn');
const heading = (page: Page) => page.locator('.prefs .pf-head h2');

async function openSettings(page: Page, w: World) {
  await page.locator(settingsBtn(w)).click();
  await expect(sheet(page)).toHaveClass(/\bon\b/);
}
async function section(page: Page, id: string) {
  await page.locator(`.prefs .pf-it[data-sec="${id}"]`).click();
  await expect(page.locator(`.prefs .pf-it[data-sec="${id}"]`)).toHaveAttribute('aria-current', 'true');
}
async function closed(page: Page) {
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('.pf-scrim')).toHaveCount(0);
}
/** Waits for the board's first terminal (the app starts a real shell). */
async function ready(page: Page) {
  await expect.poll(() => read<number>(page, "tiles.filter(t=>t.term).length"), { timeout: 30_000 }).toBeGreaterThan(0);
}

/* ---------------- the app's top bar ---------------- */

test.describe('top bar', { tag: ['@app', '@frame', '@settings'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('icon, Nova, ADMIN only when elevated, then Settings and Keyboard shortcuts; window buttons on the right', async ({ app }) => {
    const { page } = app;
    await ready(page);
    // the machine strip comes once Rust has read the machine
    await expect(page.locator('#side-full .side-foot #ms')).toHaveCount(1, { timeout: 20_000 });
    const order = await page.evaluate(() =>
      [...document.getElementById('topbar')!.children].map((e) => e.id || e.className),
    );
    expect(order).toEqual(['tb-brand', 'tb-admin', 'tb-sep', 'tb-set', 'tb-keys', 'tb-cc', 'ck-pills', 'nova-ai', 'tb-use', 'tb-web', 'tb-ctl']);
    await expect(page.locator('#topbar .tb-name')).toHaveText('Nova');
    await expect(page.locator('#topbar .tb-ctl button')).toHaveCount(3);
    await expect(page.locator('#tb-set')).toHaveAttribute('aria-label', 'Settings');
    await expect(page.locator('#tb-keys')).toHaveAttribute('aria-label', 'Keyboard shortcuts');

    // ADMIN shows only when Nova runs elevated (the sandbox runs as the test run does); simulated both ways
    await expect(page.locator('#tb-admin')).toBeVisible({ visible: runnerElevated() });
    const before = await read<string>(page, 'ADMIN.mode');
    await read(page, "ADMIN.mode='elevated';frameAdmin()");
    await expect(page.locator('#tb-admin')).toBeVisible();
    await read(page, "ADMIN.mode='none';frameAdmin()");
    await expect(page.locator('#tb-admin')).toBeHidden();
    await read(page, `ADMIN.mode=${JSON.stringify(before)};frameAdmin()`);

    // The Fleet icon is painted for the screen: its pixels match its size times the pixel density
    const icon = await page.evaluate(() => {
      const c = document.getElementById('tb-icon') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      return { px: c.width, css: r.width, dpr: devicePixelRatio, lit: c.getContext('2d')!.getImageData(c.width >> 1, c.width >> 1, 1, 1).data[3] };
    });
    expect(icon.px).toBe(Math.round(icon.css * icon.dpr));
    expect(icon.lit).toBeGreaterThan(0);
    // ...and again at another text size
    await read(page, 'setSize(20)');
    await expect.poll(() => page.evaluate(() => (document.getElementById('tb-icon') as HTMLCanvasElement).width)).toBe(
      Math.round(((16 * 20) / 13) * icon.dpr),
    );
    await read(page, 'setSize(16)');

    // The gear left the sidebar and the rail in the app
    await expect(page.locator('#set-btn')).toBeHidden();
    await expect(page.locator('#keys-btn')).toBeHidden();
    await expect(page.locator('#rail-set')).toBeHidden();
    expect(app.consoleErrors).toEqual([]);
  });

  test('the two buttons are not a drag region: a double-click on them never maximizes', async ({ app }) => {
    const { page } = app;
    expect(
      await page.evaluate(() => [...document.querySelectorAll('[data-tauri-drag-region]')].map((e) => e.id + '=' + e.getAttribute('data-tauri-drag-region'))),
    ).toEqual(['topbar=deep', 'tb-brand=false']);
    for (const id of ['#tb-set', '#tb-keys']) {
      await expect(page.locator(id)).not.toHaveAttribute('data-tauri-drag-region');
      expect(await page.locator(id).evaluate((e) => e.tagName)).toBe('BUTTON');
    }
    expect(await win(page, 'isMaximized')).toBe(false);
    // The second press of a double-click, as Tauri's drag script reads it (e.detail === 2)
    for (const id of ['#tb-set', '#tb-keys'])
      await page.evaluate(
        (id) => document.querySelector(id)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, button: 0, detail: 2 })),
        id,
      );
    // A real double-click: the second click closes what the first opened
    await page.locator('#tb-set').dblclick();
    await page.waitForTimeout(600);
    expect(await win(page, 'isMaximized')).toBe(false);
    await closed(page);
    // The strip itself still maximizes on a double-click (and restores)
    await page.evaluate(() =>
      document.querySelector('#topbar .tb-sep')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, button: 0, detail: 2 })),
    );
    await expect.poll(() => win(page, 'isMaximized')).toBe(true);
    await page.locator('#tb-max').click();
    await expect.poll(() => win(page, 'isMaximized')).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('tooltips name the button and its key', async ({ app }) => {
    const { page } = app;
    await page.locator('#tb-set').hover();
    const tip = page.locator('.tip.on');
    await expect(tip).toHaveText('SettingsCtrl,');
    await expect(tip.locator('kbd')).toHaveText(['Ctrl', ',']);
    // moving straight to the next button shows its tooltip at once
    await page.locator('#tb-keys').hover();
    await expect(tip).toHaveText('Keyboard shortcutsCtrl/', { timeout: 300 });
    await page.mouse.move(600, 400);
    await expect(page.locator('.tip.on')).toHaveCount(0);
    // keyboard focus shows it too, and the buttons name their keys
    await expect(page.locator('#tb-set')).toHaveAttribute('aria-keyshortcuts', 'Control+Comma');
    await expect(page.locator('#tb-keys')).toHaveAttribute('aria-keyshortcuts', 'Control+Slash');
    await page.keyboard.press('Shift');
    await page.locator('#tb-keys').focus();
    await expect(page.locator('.tip.on')).toHaveText('Keyboard shortcutsCtrl/');
    await page.locator('#tb-keys').blur();
    await expect(page.locator('.tip.on')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('sidebar header in the demo', { tag: ['@demo', '@settings'] }, () => {
  test('keeps Settings, Keyboard shortcuts and the Control center in the deck head with +; no top bar', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('#topbar')).toHaveCount(0);
    // the Fleet Deck's head: "Nova" with its buttons, the search field and +, the root pill and follow
    const ids = await page.evaluate(() => [...document.querySelectorAll('.deck-head button')].map((b) => b.id));
    expect(ids).toEqual(['side-btn', 'side-hide-btn', 'set-btn', 'keys-btn', 'cc-btn', 'new-btn', 'web-btn', 'follow-btn']);
    for (const id of ['#set-btn', '#keys-btn', '#cc-btn']) await expect(page.locator(id)).toBeVisible();
    // the buttons fit the header, at the narrowest sidebar too
    const fits = () =>
      page.evaluate(() => {
        const h = document.querySelector('.deck-head')!;
        const r = h.getBoundingClientRect();
        const name = h.querySelector('.deck-brand b')!;
        return name.scrollWidth <= name.clientWidth && [...h.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= r.right + 0.5);
      });
    expect(await fits()).toBe(true);
    await page.evaluate(() => localStorage.setItem('canvas-terminal-side', JSON.stringify({ w: 220 })));
    await page.reload({ waitUntil: 'load' });
    await expect.poll(() => page.evaluate(() => document.getElementById('side')!.offsetWidth)).toBe(220);
    expect(await fits()).toBe(true);
    expect(consoleErrors).toEqual([]);
  });
});

/* ---------------- the sheet, in both worlds ---------------- */

/** Each test runs in the app and in the demo, with that world's page and console errors. */
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

bodies.push(['opens from its buttons, Ctrl+, and Ctrl+/; sections switch; Escape and the dimmed board close it', async (page, errors, w) => {
      await ready(page);

      // Settings button: opens on Appearance; a second click closes it
      await openSettings(page, w);
      await expect(heading(page)).toHaveText('Appearance');
      await expect(sheet(page)).toHaveAttribute('role', 'dialog');
      await expect(page.locator(settingsBtn(w))).toHaveAttribute('aria-expanded', 'true');
      const names = await page.locator('.prefs .pf-it').allTextContents();
      expect(names).toEqual(['General', 'Appearance', 'Shortcuts', 'Terminals', 'Browser', 'Pushing', 'Agents', 'Backup', 'Nova AI', 'Nova AI keys and usage', 'About and logs']);
      for (const n of names) {
        // the whole name (Nova AI and Nova AI keys and usage both hold "Nova AI")
        await page.locator('.prefs .pf-it', { hasText: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).click();
        await expect(heading(page)).toHaveText(n);
      }
      await section(page, 'terminal');
      // A second click on the button closes it (in the demo the sheet now covers the sidebar button, so Escape stands in)
      if (w === 'demo') await page.keyboard.press('Escape');
      else await page.locator(settingsBtn(w)).click();
      await closed(page);
      await expect(page.locator(settingsBtn(w))).toHaveAttribute('aria-expanded', 'false');

      // It opens again where it was; the Shortcuts button goes straight to the shortcuts
      await openSettings(page, w);
      await expect(heading(page)).toHaveText('Terminals');
      if (w === 'demo') {
        await page.keyboard.press('Escape');
        await closed(page);
      }
      await page.locator(keysBtn(w)).click();
      await expect(heading(page)).toHaveText('Shortcuts');
      await expect(page.locator(keysBtn(w))).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.prefs [data-keyq]')).toBeFocused();

      // Escape closes it
      await page.keyboard.press('Escape');
      await closed(page);

      // Ctrl+, from a terminal: the sheet opens at once, and Escape gives the terminal its focus back
      await clickTerm(page);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.xterm'))).toBe(true);
      await page.keyboard.press('Control+Comma');
      await expect(sheet(page)).toHaveClass(/\bon\b/);
      await expect(heading(page)).toHaveText('Terminals');
      await page.keyboard.press('Control+Slash');
      await expect(heading(page)).toHaveText('Shortcuts');
      await page.keyboard.press('Control+Comma');
      await expect(heading(page)).toHaveText('Terminals');
      await page.keyboard.press('Escape');
      await closed(page);
      expect(await page.evaluate(() => !!document.activeElement?.closest('.xterm'))).toBe(true);
      // Ctrl+/ in a terminal stays the shell's (undo): the sheet stays shut and the terminal sends Ctrl+_ (0x1f) to its
      // shell. The key event goes straight to the terminal's textarea, with the key code xterm reads, so no layout matters.
      for (const which of ['term', 'agent'])
        if (await read<boolean>(page, `tiles.some(t=>t.kind==='${which}')`)) {
          const sent = await page.evaluate((which) => {
            const t = (globalThis as any).eval('tiles').find((t: any) => t.kind === which);
            const out: string[] = [];
            const sub = t.term.onData((d: string) => out.push(d));
            const e = new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true });
            Object.defineProperty(e, 'keyCode', { get: () => 191 });
            Object.defineProperty(e, 'which', { get: () => 191 });
            t.term.textarea.dispatchEvent(e);
            sub.dispose();
            return out;
          }, which);
          expect(sent, which).toEqual(['\x1f']);
          await page.waitForTimeout(200);
          await expect(sheet(page)).toHaveCount(0);
        }
      // ...and the same key from the sidebar opens the shortcuts
      await page.locator('#deck-list').focus();
      await page.keyboard.press('Control+Slash');
      await expect(heading(page)).toHaveText('Shortcuts');
      await page.keyboard.press('Escape');
      await closed(page);
      await clickTerm(page);
      // the keys on the Hebrew layout: the key's position counts, not its letter
      await page.evaluate(() =>
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ת', code: 'Comma', ctrlKey: true, bubbles: true, cancelable: true })),
      );
      await expect(sheet(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await closed(page);
      // ...and Ctrl+Q on that layout (key "/") opens nothing
      await page.evaluate(() =>
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'KeyQ', ctrlKey: true, bubbles: true, cancelable: true })),
      );
      await page.waitForTimeout(200);
      await expect(sheet(page)).toHaveCount(0);

      // The dimmed board closes it (opened from an empty spot of the board)
      await page.locator('#board').focus();
      await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
      await page.keyboard.press('Control+Slash');
      await expect(sheet(page)).toHaveClass(/\bon\b/);
      const vp = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
      await page.mouse.click(8, vp.height - 8);
      await closed(page);

      // While Nova asks a question, Ctrl+, does nothing (the question stays on top)
      await page.evaluate(() => {
        (globalThis as any).eval("askChoice('A question','For the test',[['cancel','Cancel',true]])");
      });
      await expect(page.locator('.dlg.on')).toBeVisible();
      await page.keyboard.press('Control+Comma');
      await page.waitForTimeout(200);
      await expect(sheet(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('.dlg')).toHaveCount(0);
      expect(errors).toEqual([]);
}]);

bodies.push(['two text sizes: the keys change the one that has the focus, the wheel the one under the pointer', async (page, errors, w) => {
      await ready(page);
      await read(page, "(Object.assign(SET,{size:16,tsize:16}),applySettings(true))");
      const sizes = () => read<number[]>(page, '[SET.size,SET.tsize,tiles.find(t=>t.term).term.options.fontSize]');
      await read(page, 'tiles.find(t=>t.term).term.focus()');
      await page.keyboard.press('Control+Equal');
      await expect.poll(sizes).toEqual([16, 17, 17]);
      await page.locator('#deck-list').focus();
      await page.keyboard.press('Control+Equal');
      await expect.poll(sizes).toEqual([17, 17, 17]);
      // the wheel needs no click: over the terminal while the sidebar has the focus
      const term = page.locator('section.tile.k-term .xterm, section.tile.k-agent .xterm').first();
      await term.hover();
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -100);
      await expect.poll(sizes).toEqual([17, 18, 18]);
      await page.locator('#side').hover();
      await page.mouse.wheel(0, 100);
      await expect.poll(sizes).toEqual([16, 18, 18]);
      await page.keyboard.up('Control');
      await read(page, 'tiles.find(t=>t.term).term.focus()');
      await page.keyboard.press('Control+Digit0');
      await expect.poll(sizes).toEqual([16, 16, 16]);
      await openSettings(page, w);
      await section(page, 'appearance');
      const range = page.locator('.prefs input[data-set="tsize"]');
      await range.focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('.prefs [data-out="tsize"]')).toHaveText('17px');
      await expect.poll(sizes).toEqual([16, 17, 17]);
      await page.keyboard.press('Escape');
      await closed(page);
      await read(page, 'setSize(16,"tsize")');
      expect(errors).toEqual([]);
}]);

bodies.push(['every setting applies at once and survives a reload', async (page, errors, w) => {
      await ready(page);
      const shell0 = await read<string>(page, 'defaultShell().id');
      await openSettings(page, w);
      await section(page, 'appearance');

      // Text size: the slider, by its arrow keys
      const range = page.locator('.prefs input[data-set="size"]');
      await range.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('.prefs [data-out="size"]')).toHaveText('18px');
      await expect.poll(() => read<string>(page, "getComputedStyle(document.documentElement).getPropertyValue('--k')")).toBe(String(18 / 13));
      // Ctrl+= and Ctrl+- reach Nova while the sheet is open, and the slider follows
      await page.keyboard.press('Control+Equal');
      await expect(page.locator('.prefs [data-out="size"]')).toHaveText('19px');
      await expect(range).toHaveValue('19');
      await page.keyboard.press('Control+Minus');
      await expect(range).toHaveValue('18');

      // Reduce effects
      const lite = page.locator('.prefs [data-sw="lite"]');
      await expect(lite).toHaveAttribute('aria-checked', 'false');
      await lite.click();
      await expect(lite).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('html')).toHaveClass(/\blite\b/);
      // Link flow: the links' dashes move in fewer steps (the same flow, cheaper to draw under the glass)
      const flow = page.locator('.prefs select[data-set="flow"]');
      await expect(flow).toHaveValue('smooth');
      await flow.selectOption('fps10');
      await expect(page.locator('html')).toHaveAttribute('data-flow', 'fps10');
      expect(
        await page.evaluate(() => {
          const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          document.querySelector('svg.links')!.append(p);
          const v = getComputedStyle(p).animationTimingFunction;
          p.remove();
          return v;
        }),
      ).toContain('steps(14');
      await flow.selectOption('smooth');
      await expect(page.locator('html')).toHaveAttribute('data-flow', 'smooth');

      // Code font and terminal history
      await page.locator('.prefs select[data-set="code"]').selectOption('consolas');
      await expect.poll(() => read<string>(page, "getComputedStyle(document.documentElement).getPropertyValue('--mono')")).toContain('Consolas');
      await section(page, 'terminal');
      await page.locator('.prefs select[data-set="history"]').selectOption('5000');
      await expect.poll(() => read<number[]>(page, 'tiles.filter(t=>t.term).map(t=>t.term.options.scrollback)')).toEqual(
        expect.arrayContaining([5000]),
      );
      expect(new Set(await read<number[]>(page, 'tiles.filter(t=>t.term).map(t=>t.term.options.scrollback)'))).toEqual(new Set([5000]));

      // Default shell: Command Prompt, from Shells
      await section(page, 'terminal');
      const cmd = page.locator('.prefs [data-shell="cmd"]');
      await expect(cmd).toHaveText('Set default');
      await cmd.click();
      await expect(cmd).toHaveText('Default');
      await expect(cmd).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.prefs .toast.on')).toHaveText('Command Prompt is now the default');
      expect(await read<string>(page, 'defaultShell().id')).toBe('cmd');

      // Detailed logs
      await section(page, 'about');
      const dlog = page.locator('.prefs [data-sw="detailedLogs"]');
      await dlog.click();
      await expect(dlog).toHaveAttribute('aria-checked', 'true');
      expect(await read<boolean>(page, 'SET.detailedLogs')).toBe(true);
      await page.keyboard.press('Escape');
      await closed(page);

      // The + menu marks the new default and no longer holds Set default or the administrator switch
      await page.locator('#new-btn').click();
      const menu = page.locator('.menu.on');
      await expect(menu.locator('.mi', { hasText: 'Command Prompt' }).locator('.def.on')).toHaveText('Default');
      await expect(menu.locator('.def')).toHaveCount(1);
      await expect(menu.locator('.switch')).toHaveCount(0);
      await expect(menu).not.toContainText('Set default');
      await expect(menu).not.toContainText('administrator');
      await page.keyboard.press('Escape');

      // After a reload every setting is still there
      await page.reload({ waitUntil: 'load' });
      await ready(page);
      await expect(page.locator('html')).toHaveClass(/\blite\b/);
      expect(await read<string>(page, "getComputedStyle(document.documentElement).getPropertyValue('--k')")).toBe(String(18 / 13));
      await expect.poll(() => read<number[]>(page, 'tiles.filter(t=>t.term).map(t=>t.term.options.scrollback)')).toEqual(
        expect.arrayContaining([5000]),
      );
      expect(await read<string>(page, 'defaultShell().id')).toBe('cmd');
      expect(await read<boolean>(page, 'SET.detailedLogs')).toBe(true);
      await openSettings(page, w);
      await expect(page.locator('.prefs [data-sw="lite"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.prefs input[data-set="size"]')).toHaveValue('18');
      await expect(page.locator('.prefs select[data-set="code"]')).toHaveValue('consolas');
      await section(page, 'terminal');
      await expect(page.locator('.prefs select[data-set="history"]')).toHaveValue('5000');
      await section(page, 'terminal');
      await expect(page.locator('.prefs [data-shell="cmd"]')).toHaveAttribute('aria-pressed', 'true');
      await section(page, 'about');
      await expect(page.locator('.prefs [data-sw="detailedLogs"]')).toHaveAttribute('aria-checked', 'true');

      // Reset to defaults (About) puts back fonts, size, history, effects and logs; the shell goes back by hand
      await section(page, 'about');
      // whether agents ask for permission stays as the user set it, on or off
      const defaults = await read<object>(page, 'SET_DEFAULT');
      await read(page, '(SET.agentFree=false,1)');
      await page.locator('.prefs [data-act="reset"]').click();
      await expect(page.locator('html')).not.toHaveClass(/\blite\b/);
      expect(await read<object>(page, 'SET')).toEqual({ ...defaults, agentFree: false });
      expect(await read<boolean>(page, "store.get('canvas-terminal-settings').agentFree")).toBe(false);
      // Nova AI's press, after a spoken yes, is a script's click
      await read(page, "(document.querySelector('.prefs [data-act=\"reset\"]').click(),1)");
      expect(await read<boolean>(page, 'SET.agentFree')).toBe(false);
      await read(page, '(SET.agentFree=true,1)');
      await page.locator('.prefs [data-act="reset"]').click();
      expect(await read<object>(page, 'SET')).toEqual(defaults);
      await section(page, 'terminal');
      await page.locator(`.prefs [data-shell="${shell0}"]`).click();
      expect(await read<string>(page, 'defaultShell().id')).toBe(shell0);
      await page.keyboard.press('Escape');
      await closed(page);
      expect(errors).toEqual([]);
}]);

bodies.push(['Shortcuts: one table, every row has a handler, and the search filters', async (page, errors, w) => {
      await ready(page);
      await page.locator('#deck-list').focus();
      await page.keyboard.press('Control+Slash');
      await expect(heading(page)).toHaveText('Shortcuts');

      // The list is the table: the rows for this world, in order, with their keys
      const table = await read<{ id: string; keys: string; app: boolean }[]>(
        page,
        "KEYS.flatMap(g=>g.items.map(it=>({id:it.id,keys:keyText(it.k),app:!!it.app})))",
      );
      const here = table.filter((r) => w === 'app' || !r.app);
      const rows = page.locator('.prefs .hk');
      await expect(rows).toHaveCount(here.length);
      expect(await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).toEqual(here.map((r) => r.id));
      const caps = await rows.evaluateAll((els) => els.map((e) => [...e.querySelectorAll('.keys kbd')].map((k) => k.textContent).join('+')));
      expect(caps).toEqual(here.map((r) => r.keys));
      expect(await page.locator('.prefs .hk-area').allTextContents()).toEqual(['App', 'Windows', 'Terminal', 'Files', 'Search', 'Sidebar', 'Claude list', 'Browser', 'Agents']);
      // The app-only keys show only in the app
      await expect(page.locator('.prefs .hk[data-key="side.delete"]')).toHaveCount(w === 'app' ? 1 : 0);
      await expect(page.locator('.prefs .hk[data-key="app.reload"]')).toHaveCount(w === 'app' ? 1 : 0);
      // The new keys are listed
      for (const id of ['app.settings', 'app.shortcuts']) await expect(page.locator(`.prefs .hk[data-key="${id}"]`)).toHaveCount(1);

      // Every listed key exists: each id has a "keys:" comment on its handler in the page (page/), and every comment names a listed id
      const ids = table.map((r) => r.id).sort();
      expect(new Set(ids).size).toBe(ids.length);
      expect(handlerIds()).toEqual(ids);

      // The search filters by words and keys, highlights, and says when nothing matches
      const q = page.locator('.prefs [data-keyq]');
      await q.fill('copy');
      const hits = await rows.allTextContents();
      expect(hits.length).toBeGreaterThan(0);
      for (const t of hits) expect(t.toLowerCase()).toContain('copy');
      await expect(page.locator('.prefs .hk mark').first()).toHaveText(/copy/i);
      await q.fill('ctrl+s');
      expect(await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).toEqual(
        here.filter((r) => r.keys.toLowerCase().includes('ctrl+s')).map((r) => r.id),
      );
      await q.fill('zzqx');
      await expect(rows).toHaveCount(0);
      await expect(page.locator('.prefs .pf-empty')).toHaveText('No shortcut matches "zzqx"');
      // Escape clears the search first, then closes
      await page.keyboard.press('Escape');
      await expect(q).toHaveValue('');
      await expect(rows).toHaveCount(here.length);
      await page.keyboard.press('Escape');
      await closed(page);

      // The left search finds a section by its words
      await openSettings(page, w);
      await page.locator('.prefs [data-navq]').fill('scrollback');
      await expect(heading(page)).toHaveText('Results');
      // every other section is dimmed (counted from the list, so a new section needs no change here)
      await expect(page.locator('.prefs .pf-it:not(.dim)')).toHaveCount(1);
      await expect(page.locator('.prefs .pf-it:not(.dim)')).toHaveAttribute('data-sec', 'terminal');
      await expect(page.locator('.prefs .pf-it.dim')).toHaveCount(await read<number>(page, 'pfSections().length-1'));
      await page.locator('.prefs [data-navq]').fill('');
      await expect(page.locator('.prefs .pf-it.dim')).toHaveCount(0);
      await expect(heading(page)).not.toHaveText('Results');
      await page.keyboard.press('Escape');
      await closed(page);

      // A few listed keys, pressed for real: Ctrl+0, Ctrl+B both ways, Ctrl+Shift+T
      await read(page, 'setSize(18)');
      await page.locator('#deck-list').focus();
      await page.keyboard.press('Control+Digit0');
      await expect.poll(() => read<number>(page, 'SET.size')).toBe(16);
      const folded = await read<boolean>(page, 'SIDE.collapsed');
      await page.keyboard.press('Control+KeyB');
      await expect.poll(() => read<boolean>(page, 'SIDE.collapsed')).toBe(!folded);
      await page.keyboard.press('Control+KeyB');
      await expect.poll(() => read<boolean>(page, 'SIDE.collapsed')).toBe(folded);
      const n = await read<number>(page, 'tiles.length');
      await page.keyboard.press('Control+Shift+KeyT');
      await expect.poll(() => read<number>(page, 'tiles.length')).toBe(n + 1);
      await read(page, 'closeTile(tiles[tiles.length-1])');
      expect(errors).toEqual([]);
}]);

bodies.push(['the list is in four groups; a long note waits behind More; a search shows the rows and they work there', async (page, errors, w) => {
      await ready(page);
      await openSettings(page, w);
      expect(await page.locator('.prefs .pf-ng').allTextContents()).toEqual(['Nova', 'Work', 'AI', 'Help']);
      // More opens the whole note, Less folds it
      await section(page, 'general');
      const row = page.locator('.prefs .pf-row', { has: page.locator('[data-sw="notify"]') });
      await expect(row.locator('.long')).toBeHidden();
      await row.locator('[data-more]').click();
      await expect(row.locator('.long')).toBeVisible();
      await expect(row.locator('[data-more]')).toHaveText('Less');
      await row.locator('[data-more]').click();
      await expect(row.locator('.long')).toBeHidden();
      // the found row under its section's name, and its switch works right there
      const q = page.locator('.prefs [data-navq]');
      await q.fill('detailed logs');
      await expect(page.locator('.prefs .pf-body .pf-card-t')).toHaveText(['About and logs']);
      const sw = page.locator('.prefs [data-sw="detailedLogs"]');
      await sw.click();
      await expect(sw).toHaveAttribute('aria-checked', 'true');
      await sw.click();
      // a shortcut is found too, and Open carries the words into its own search
      await q.fill('drift');
      await page.locator('.prefs .pf-body [data-sec="keys"]').click();
      await expect(heading(page)).toHaveText('Shortcuts');
      await expect(page.locator('.prefs [data-keyq]')).toHaveValue('drift');
      await expect(page.locator('.prefs .hk[data-key="app.drift"]')).toHaveCount(1);
      await expect(q).toHaveValue('');
      // nothing found, then Escape brings the page back
      await q.fill('zzqx');
      await expect(page.locator('.prefs .pf-empty')).toHaveText('No setting matches');
      await page.keyboard.press('Escape');
      await expect(heading(page)).toHaveText('General');
      // a section that moved is still found by its old name
      for (const [old, now] of [['admin', 'General'], ['shells', 'Terminals'], ['search', 'Terminals'], ['logs', 'About and logs']]) {
        await read(page, `(pfShow('${old}',false),1)`);
        await expect(heading(page)).toHaveText(now);
      }
      // the X closes it
      await page.locator('.prefs .pf-x').click();
      await closed(page);
      expect(errors).toEqual([]);
}]);

bodies.push(['the search takes words in any order, plurals and other names; Open goes to the setting; the line under the pointer is marked', async (page, errors, w) => {
      await ready(page);
      await openSettings(page, w);
      const q = page.locator('.prefs [data-navq]'), body = page.locator('.prefs .pf-body');
      for (const [words, control] of [['dark mode', '[data-seg="mode"]'], ['theme', '[data-seg="mode"]'], ['fonts', '[data-set="code"]'], ['size text', '[data-set="size"]'], ['scrollback', '[data-set="history"]'], ['statusline', '[data-sw="claudeRow"]']]) {
        await q.fill(words);
        await expect(body.locator(control).first(), words).toBeVisible();
      }
      // a setting on a page of its own has its name, and Open brings it up
      await q.fill('api key');
      await body.getByRole('button', { name: 'Open Google AI keys', exact: true }).click();
      await expect(heading(page)).toHaveText('Nova AI keys and usage');
      await expect(page.locator('.prefs [data-na="keys"]')).toBeFocused();
      await q.fill('quiet hours');
      await body.getByRole('button', { name: 'Open Quiet hours', exact: true }).click();
      await expect(heading(page)).toHaveText('Nova AI');
      await expect(page.locator('.prefs [data-nv-fh="tell"]')).toBeFocused();
      await expect(page.locator('.prefs [data-nv-row="quiet"]')).toBeVisible();
      // the line under the pointer, and only that one
      await section(page, 'general');
      const lit = (sw: string) => page.locator('.prefs .pf-row', { has: page.locator(`[data-sw="${sw}"]`) }).evaluate((e) => getComputedStyle(e, '::before').opacity);
      await page.locator('.prefs [data-sw="notify"]').hover();
      await expect.poll(() => lit('notify')).toBe('1');
      expect(await lit('notifyText')).toBe('0');
      await page.keyboard.press('Escape');
      await closed(page);
      expect(errors).toEqual([]);
}]);

bodies.push(['Logs and About', async (page, errors, w) => {
      await openSettings(page, w);
      await section(page, 'about');
      await expect(page.locator('.prefs [data-act="logs"], .prefs [data-act="copylog"]')).toHaveText(w === 'app' ? 'Open logs folder' : 'Copy log');
      const about = page.locator('.prefs .pf-about');
      await expect(about.locator('b')).toHaveText('Nova');
      if (w === 'app') {
        const version = JSON.parse(fs.readFileSync(path.join(REPO, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
        await expect(about.locator('[data-out="version"]')).toHaveText('Version ' + version);
        await expect(page.locator('.prefs [data-act="openrepo"]')).toHaveText('Open');
      } else {
        await expect(about.locator('[data-out="version"]')).toHaveText('Demo with sample files');
        await expect(page.locator('.prefs a.mini')).toHaveAttribute('href', 'https://github.com/blakazulu/nova');
        await expect(page.locator('.prefs a.mini')).toHaveAttribute('target', '_blank');
      }
      await expect(page.locator('.prefs .pf-row', { hasText: 'Source code' }).locator('.url')).toHaveText('github.com/blakazulu/nova');
      // Tab stays inside the sheet, and Shift+Tab wraps from the first control to the last
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement?.closest('.prefs'))).toBe(true);
      }
      const ends = () =>
        page.evaluate(() => {
          const f = [...document.querySelectorAll('.prefs button:not(:disabled),.prefs input,.prefs select,.prefs a[href]')].filter(
            (x) => x.getClientRects().length,
          );
          const a = document.activeElement;
          return { first: a === f[0], last: a === f[f.length - 1] };
        });
      await page.locator('.prefs [data-navq]').focus();
      expect(await ends()).toEqual({ first: true, last: false });
      await page.keyboard.press('Shift+Tab');
      expect(await ends()).toEqual({ first: false, last: true });
      await page.keyboard.press('Tab');
      expect(await ends()).toEqual({ first: true, last: false });
      await page.keyboard.press('Escape');
      await closed(page);
      expect(errors).toEqual([]);
}]);

/** A keydown fired at an element, as another keyboard layout would send it. */
const fire = (page: Page, selector: string, init: KeyboardEventInit) =>
  page.evaluate(
    ([selector, init]) => {
      const el = selector === ':focus' ? document.activeElement! : document.querySelector(selector)!;
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    },
    [selector, init] as const,
  );

bodies.push(['keys by position on other layouts, never with AltGr; Ctrl+- on the German layout', async (page, errors, w) => {
      await ready(page);
      // Ctrl+Shift+T on the Hebrew layout (key "א") opens a terminal; with AltGr (Ctrl+Alt) it does not
      await page.locator('#deck-list').focus();
      const n = await read<number>(page, 'tiles.length');
      await fire(page, 'body', { key: 'א', code: 'KeyT', ctrlKey: true, shiftKey: true, altKey: true });
      await page.waitForTimeout(300);
      expect(await read<number>(page, 'tiles.length')).toBe(n);
      await fire(page, 'body', { key: 'א', code: 'KeyT', ctrlKey: true, shiftKey: true });
      await expect.poll(() => read<number>(page, 'tiles.length')).toBe(n + 1);
      await read(page, 'closeTile(tiles[tiles.length-1])');

      // Ctrl+Shift+C in a terminal on the Hebrew layout (key "ב") copies; AltGr+Shift+C (Polish Ć) does not
      await read(page, "tiles.find(t=>t.term).term.selectAll()");
      const ta = 'section.tile .xterm textarea';
      await read(page, "document.getElementById('toast').classList.remove('on')");
      await fire(page, ta, { key: 'Ć', code: 'KeyC', ctrlKey: true, shiftKey: true, altKey: true });
      await page.waitForTimeout(300);
      await expect(page.locator('#toast.on')).toHaveCount(0);
      await fire(page, ta, { key: 'ב', code: 'KeyC', ctrlKey: true, shiftKey: true });
      await expect(page.locator('#toast.on')).toHaveText(/^(Copied|Copy was blocked)$/);

      // Ctrl+S in the editor on the Hebrew layout (key "ד") saves; AltGr+S (Polish ś) does not
      const file = await read<string>(page, w === 'app' ? "E2E_ROOT+'\\\\alpha\\\\src\\\\app.js'" : "DEMO_ROOT+'/README.md'");
      await read(page, `openFileTile(${JSON.stringify(file)})`);
      const edit = page.locator('section.tile textarea[aria-label^="Edit "]').first();
      await expect(edit).toBeVisible();
      const before = await edit.inputValue();
      await edit.fill(before + '\n');
      const dirty = () => read<boolean>(page, "tiles.find(t=>t.kind==='file').view.dirty");
      await expect.poll(dirty).toBe(true);
      await fire(page, ':focus', { key: 'ś', code: 'KeyS', ctrlKey: true, altKey: true });
      await page.waitForTimeout(300);
      expect(await dirty()).toBe(true);
      await fire(page, ':focus', { key: 'ד', code: 'KeyS', ctrlKey: true });
      await expect.poll(dirty).toBe(false);
      // put the file back
      await edit.fill(before);
      await fire(page, ':focus', { key: 's', code: 'KeyS', ctrlKey: true });
      await expect.poll(dirty).toBe(false);
      await read(page, "closeTile(tiles.find(t=>t.kind==='file'))");

      // Ctrl+- on the German layout comes from the Slash key: it makes the text smaller, it opens nothing
      await read(page, 'setSize(16)');
      await page.locator('#deck-list').focus();
      await fire(page, 'body', { key: '-', code: 'Slash', ctrlKey: true });
      await expect.poll(() => read<number>(page, 'SET.size')).toBe(15);
      await expect(sheet(page)).toHaveCount(0);
      // ...and Ctrl+0 on a layout that puts 0 elsewhere still resets it
      await fire(page, 'body', { key: '0', code: 'Comma', ctrlKey: true });
      await expect.poll(() => read<number>(page, 'SET.size')).toBe(16);
      await expect(sheet(page)).toHaveCount(0);
      expect(errors).toEqual([]);
}]);

bodies.push(['the board behind is inert, a closing sheet reopens in place, and the left search keeps the admin words where they belong', async (page, errors, w) => {
      await ready(page);
      await expect(page.locator(settingsBtn(w))).toHaveAttribute('aria-keyshortcuts', 'Control+Comma');
      await expect(page.locator(keysBtn(w))).toHaveAttribute('aria-keyshortcuts', 'Control+Slash');
      const inert = () => read<boolean>(page, "document.getElementById('app').inert");
      expect(await inert()).toBe(false);
      await openSettings(page, w);
      expect(await inert()).toBe(true);
      // Closed with a click on the dimmed board, then opened again while it fades: one sheet, turned back
      const vp = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
      await page.mouse.click(8, vp.height - 8);
      await expect(sheet(page)).toHaveClass(/\bout\b/);
      expect(await inert()).toBe(false);
      await page.keyboard.press('Control+Comma');
      await page.waitForTimeout(500);
      await expect(sheet(page)).toHaveCount(1);
      await expect(page.locator('.pf-scrim')).toHaveCount(1);
      await expect(sheet(page)).toHaveClass(/\bon\b/);
      await expect(sheet(page)).not.toHaveClass(/\bout\b/);
      await expect(page.locator('.pf-scrim')).toHaveClass(/\bon\b/);
      expect(await inert()).toBe(true);
      if (w === 'app') {
        // the top bar stays usable: its buttons close and switch the sheet
        await page.locator('#tb-keys').click();
        await expect(heading(page)).toHaveText('Shortcuts');
        await page.locator('#tb-keys').click();
        await page.locator('#tb-set').click();
        await page.waitForTimeout(500);
        await expect(sheet(page)).toHaveCount(1);
        await expect(sheet(page)).toHaveClass(/\bon\b/);
      }
      // The left search: "sudo" no longer finds Shells, and "artifact" finds nothing (the Claude artifact is gone)
      const q = page.locator('.prefs [data-navq]');
      await q.fill('sudo');
      await expect(page.locator('.prefs .pf-it[data-sec="terminal"]')).toHaveClass(/\bdim\b/);
      await q.fill('artifact');
      await expect(page.locator('.prefs .pf-it[data-sec="about"]')).toHaveClass(/\bdim\b/);
      await q.fill('');
      await page.keyboard.press('Escape');
      await closed(page);
      expect(await inert()).toBe(false);
      expect(errors).toEqual([]);
}]);

bodies.push(["hkCheck takes nova.chime's default", async (page, errors) => {
      await ready(page);
      // Ctrl+Shift+; is free: no other shortcut, a key Nova can bind, and nothing a terminal needs
      expect(await read<object>(page, "hkCheck('nova.chime','Ctrl+Shift+Semicolon')")).toEqual({});
      expect(await read<string>(page, "hkItem('nova.chime').def")).toBe('Ctrl+Shift+Semicolon');
      expect(await read<string>(page, "hkTermNeeds('Ctrl+Shift+Semicolon')")).toBe('');
      expect(await read<boolean>(page, "HK_CODE.test('Semicolon')")).toBe(true);
      // another shortcut cannot take it
      expect(await read<string>(page, "hkCheck('win.new','Ctrl+Shift+Semicolon').err||''")).toBe("Ctrl+Shift+; is taken: Nova AI's chime on or off. Pick other keys");
      expect(errors).toEqual([]);
}]);

bodies.push(['Each agent works without asking for permission by a switch of its own: on at first, and only a real click changes it', async (page, errors, w) => {
      await ready(page);
      const SW = '.prefs .ai-ln[data-id="codex"] [data-ai="free"]', sw = page.locator(SW);
      const now = () => read<boolean>(page, "agFreeOn('codex')");
      const saved = () => read<unknown>(page, "store.get('canvas-terminal-settings')?.agentFree");
      // the switch takes a click only some time after its row was drawn or moved
      const settled = () => expect.poll(() => read<boolean>(page, 'Date.now()-PF.freeAt>=TT_TWICE')).toBe(true);
      /** what is drawn in f, and the click after it, are at the same moment for Nova */
      const still = async (f: () => Promise<unknown>) => {
        await read(page, '(globalThis.__now=Date.now,(t=>{Date.now=()=>t;})(Date.now()),1)');
        try {
          await f();
        } finally {
          await read(page, '(Date.now=__now,1)');
        }
      };
      // a look for the agents would draw their list again at any moment
      await expect.poll(() => read<boolean>(page, '!!AIC.info||!IN_TAURI'), { timeout: 30_000 }).toBe(true);
      await read(page, "(globalThis.__look=[aiLook,AIC.on,AIC.first],aiLook=async()=>{},AIC.on=['claude','codex'],AIC.first='claude',1)");
      try {
        expect(await read<boolean>(page, 'SET_DEFAULT.agentFree')).toBe(true);
        await openSettings(page, w);
        await section(page, 'agents');
        const row = page.locator('.prefs .ai-ln[data-id="codex"] .ai-free');
        await expect(row).toContainText('Work without asking for permission');
        await expect(row).toContainText('YOLO mode: runs commands and changes files without asking');
        // an agent that is off has none
        await expect(page.locator('.prefs [data-ai="free"]')).toHaveCount(2);
        const more = page.locator('.prefs .am-n', { hasText: 'A permission switch counts' });
        await more.locator('[data-more]').click();
        await expect(more.locator('+ .long')).toHaveText('With it on, a command could reach anything on this PC. A team does not follow these switches: it has its own, in the window that starts it.');
        await expect(sw).toHaveAttribute('aria-checked', 'true');
        // a script's click, and Nova AI, change nothing
        await read(page, `(document.querySelector('${SW}').click(),1)`);
        expect(await now()).toBe(true);
        expect(await read<object>(page, "novaRunTool('use_app',{action:'toggle',name:'Codex: work without asking for permission',on:false})")).toEqual({
          error: 'Only you decide whether agents ask for permission: click it yourself in Settings > Agents.',
        });
        expect(await now()).toBe(true);
        // nor does the user's click at the moment the row is drawn, or the list above it is drawn again
        await still(async () => {
          await read(page, "(pfShow('agents',false),1)");
          await sw.click();
          expect(await now()).toBe(true);
        });
        await settled();
        await still(async () => {
          await read(page, "(document.querySelector('.prefs [data-ai-list]')._h='',aiPaint(),1)");
          await sw.click();
          expect(await now()).toBe(true);
        });
        // the user's click after that does, and it is saved
        await settled();
        await sw.click();
        await expect(sw).toHaveAttribute('aria-checked', 'false');
        expect([await now(), await saved()]).toEqual([false, { claude: true, codex: false, open: true }]);
        // Claude's stays, and so do the start lines
        await expect(page.locator('.prefs .ai-ln[data-id="claude"] [data-ai="free"]')).toHaveAttribute('aria-checked', 'true');
        expect(await read<string[]>(page, "[agFree('claude','claude'),agFree('codex','codex')]")).toEqual(['claude --dangerously-skip-permissions', 'codex']);
        // the first form, one choice for all, still counts
        expect(await read<boolean[]>(page, "(()=>{const k=SET.agentFree;SET.agentFree=false;const r=AIS.map(a=>agFreeOn(a.id));SET.agentFree=k;return r;})()")).toEqual([false, false, false]);
        // a double click counts once
        await sw.dblclick();
        await expect(sw).toHaveAttribute('aria-checked', 'true');
        expect([await now(), await saved()]).toEqual([true, { claude: true, codex: true, open: true }]);
        // the keyboard too
        await settled();
        await sw.press('Space');
        await expect(sw).toHaveAttribute('aria-checked', 'false');
        await expect(sw).toBeFocused();
        // the search shows the switches themselves, first and in any wording, and they work there
        for (const q of ['asking for permission', 'permission', 'agents permissions', 'codex yolo']) {
          await page.locator('.prefs [data-navq]').fill(q);
          await expect(page.locator('.prefs .pf-body .pf-card-t').first(), q).toHaveText('Agents');
          await expect(sw, q).toBeVisible();
        }
        await settled();
        await sw.click();
        await expect(sw).toHaveAttribute('aria-checked', 'true');
        expect(await now()).toBe(true);
      } finally {
        await read(page, '([aiLook,AIC.on,AIC.first]=__look,SET.agentFree=true,applySettings(true),closePrefs(true),1)');
      }
      expect(errors).toEqual([]);
}]);

test.describe('settings sheet (app)', { tag: ['@app', '@settings'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('settings sheet (demo)', { tag: ['@demo', '@settings'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
