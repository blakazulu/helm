import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Always-present chips (the user, 2026-12-14): the To-dos (pad) and Time (time) chips always sit in Nova's dock, in the
 * hub's right wing and in the floating dock, also when they hold nothing. A click opens their card (its add field lets
 * the user add the first item); their card's Close only closes the card and never takes the chip away, nor does the
 * end of a talk. They can still be reordered and hidden into the tray on purpose. Event chips come and go as before.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsChip==='function'"), { timeout: 30_000 }).toBe(true);
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(SET.nova===false){SET.nova=true;applySettings();}hubSet(false,'menu');return 1})()");
}
/** Waits until no chip or card animation runs (the pulsing dots go on for ever). */
const still = (page: Page) =>
  expect.poll(() => js<number>(page, "document.getAnimations().filter(a=>a.effect?.getTiming?.().iterations!==Infinity&&a.effect?.target?.closest?.('.ns-dock,.ns-card,#hub')).length"), { timeout: 5_000 }).toBe(0);
const both = (page: Page) => js<boolean>(page, "NS.chips.has('pad')&&NS.chips.has('time')&&NS.chips.get('pad').btn.isConnected&&NS.chips.get('time').btn.isConnected");

const chips: [string, Body][] = [
  [
    'at start the To-dos and Time chips are in the hub wing, quiet, also with nothing in them; floating they stay in the dock',
    async (page, errors) => {
      await ready(page);
      expect(await both(page)).toBe(true);
      expect(await js<boolean>(page, "['pad','time'].every(k=>!NS.chips.get(k).btn.classList.contains('new')&&!NS.chips.get(k).unseen)")).toBe(true);
      expect(await js<boolean>(page, "nsInHub()&&HUB.wingR.contains(NS.chips.get('pad').btn)&&HUB.wingR.contains(NS.chips.get('time').btn)")).toBe(true);
      await js(page, "hubSet(true,'menu')");
      expect(await both(page)).toBe(true);
      expect(await js<boolean>(page, "!nsInHub()&&NS.el.parentElement===surface&&!NS.el.classList.contains('ns-none')")).toBe(true);
      await js(page, "hubSet(false,'menu')");
      expect(errors).toEqual([]);
    },
  ],
  [
    "a click opens the card; its Close closes the card and keeps the chip (empty or not)",
    async (page, errors) => {
      await ready(page);
      for (const k of ['pad', 'time']) {
        await page.locator(`#hub .ns-chip[data-kind="${k}"]`).click();
        await expect.poll(() => js<boolean>(page, `!!NS.chips.get('${k}').card`)).toBe(true);
        await still(page);
        // the empty card still has its add field
        expect(await js<boolean>(page, `!!NS.chips.get('${k}').card.querySelector('.ns-add input')`)).toBe(true);
        await page.locator(`.ns-card[data-kind="${k}"] .ns-tools .x`).click();
        await expect.poll(() => js<boolean>(page, `!NS.chips.get('${k}')?.card`)).toBe(true);
        await still(page);
        expect(await both(page)).toBe(true);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the end of a talk keeps them; an event chip still goes',
    async (page, errors) => {
      await ready(page);
      await js(page, "(()=>{nsReg('__ev',{title:'Test',icon:'',color:'var(--gold)',w:300,label:()=>'EV',tip:()=>'t',meta:()=>'m',body:b=>{b.textContent='x'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'T'});nsChip('__ev',{asked:true});return 1})()");
      await js(page, 'nsTalkEnded()');
      await expect.poll(() => js<boolean>(page, "NS.chips.has('__ev')"), { timeout: 5_000 }).toBe(false);
      expect(await both(page)).toBe(true);
      await js(page, "(()=>{delete NS_KINDS.__ev;NS.S.order=NS.S.order.filter(k=>k!=='__ev');return 1})()");
      expect(errors).toEqual([]);
    },
  ],
  [
    'they can still be hidden into the tray and shown again, and moved in the row',
    async (page, errors) => {
      await ready(page);
      await js(page, "nsHideChip('pad')");
      await expect.poll(() => js<boolean>(page, "nsHidden('pad')&&NS.chips.has('pad')&&!NS.tray.hidden")).toBe(true);
      await js(page, "nsShowChip('pad')");
      await expect.poll(() => js<boolean>(page, "!nsHidden('pad')&&NS.chips.get('pad').btn.isConnected")).toBe(true);
      const before = await js<string[]>(page, 'nsVisKinds()');
      const dir = before.indexOf('pad') === 0 ? 1 : -1;
      await js(page, `nsMoveChip('pad',${dir})`);
      expect(await js<string[]>(page, 'nsVisKinds()')).not.toEqual(before);
      await js(page, `nsMoveChip('pad',${-dir})`);
      expect(await js<string[]>(page, 'nsVisKinds()')).toEqual(before);
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });
test.describe('Nova: the always-present To-dos and Time chips (app)', { tag: ['@app', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of chips) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova: the always-present To-dos and Time chips (demo)', { tag: ['@demo', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of chips) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
