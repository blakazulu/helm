/* The game alone, on an empty page: nothing of Nova is there, so a name that only Nova's page has is an error here
 * (the storm's lights once ran on one). One project is enough: the file is the same in both worlds. */
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';

const FILE = path.resolve(__dirname, '../../lib/drift/drift.js');
const MAPS = ['fjord', 'lagoon', 'storm'];
const js = <T>(page: Page, code: string) => page.evaluate(code) as Promise<T>;
const state = (page: Page) => js<string>(page, 'H.info().state');

/** The game on a page of its own. What it says is in said, as [name, ...values]. */
async function alone(page: Page, options = '{}') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('about:blank');
  await page.setContent('<!doctype html><style>html,body{margin:0;height:100%}#h{position:fixed;inset:0}</style><div id="h" tabindex="-1"></div>');
  await page.addScriptTag({ path: FILE });
  await js(page, `window.said=[];window.H=NovaDrift.mount(document.getElementById('h'),{sound:false,test:true,
    on:new Proxy({},{get:(_,k)=>(...a)=>{said.push([k,...a]);}}),...${options}});
    for(const t of ['keydown','keyup'])addEventListener(t,e=>H.key(e));void H.start()`);
  return errors;
}
async function race(page: Page, map: string) {
  const errors = await alone(page);
  await js(page, `H.test.race('${map}')`);
  await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
  return errors;
}

test.describe('Drift alone: stunts', { tag: ['@demo', '@drift'] }, () => {
  test.beforeEach(() => { test.setTimeout(120_000); });

  for (const map of MAPS) {
    test(`${map}: it needs nothing of Nova's page`, async ({ page }) => {
      const errors = await race(page, map);
      await expect.poll(() => js<number>(page, 'H.info().drawn'), { timeout: 30_000 }).toBeGreaterThan(20);
      expect(await js(page, '[H.info().state,H.info().map,typeof L]')).toEqual(['race', map, 'undefined']);
      expect(errors).toEqual([]);
    });

    test(`${map}: every stunt is reached and left again`, async ({ page }) => {
      const errors = await race(page, map);
      const all = await js<any[]>(page, '(()=>{const l=[];for(let n=0,r;r=H.test.stunt(n);n++)l.push(r);return l;})()');
      expect(all.length).toBeGreaterThanOrEqual(7);
      for (const r of all) expect([r.name, r.on, r.off, r.rescued]).toEqual([r.name, true, true, false]);
      expect(errors).toEqual([]);
    });

    test(`${map}: six boats finish three laps`, async ({ page }) => {
      const errors = await race(page, map);
      await js(page, 'H.test.finish()');
      expect(await state(page)).toBe('done');
      const rows = await page.locator('#h #res li').allInnerTexts();
      expect(rows).toHaveLength(6);
      // the clock stops at the last boat, or after 20 minutes when one never comes in
      expect(await js<number>(page, 'H.info().clock')).toBeLessThan(900);
      expect(errors).toEqual([]);
    });
  }

  /** Over the whale of the lagoon, long in the air: the keys go down for so many seconds of it. */
  const jump = (page: Page, keys: string, held: number) =>
    js<{ said: [string, unknown][]; low: number; boost: number }>(page,
      `(()=>{let up=0;return H.test.stunt(0,(b,t,said)=>{if(said.some(s=>s[1]==='Whale bounce'))up=up<0||up&&b.wet?-1:up+1/60;
        return up>.15&&up<.15+${held}?{${keys}}:{up:1};});})()`);

  test('tricks: let go in time they land clean, held to the water they do not', async ({ page }) => {
    await race(page, 'lagoon');
    for (const [name, keys] of [['Barrel roll', 'right:1,drift:1'], ['Front flip', 'up:1,drift:1'], ['Backflip', 'down:1,drift:1']]) {
      const r = await jump(page, keys, 0.86);
      expect(r.said, name).toContainEqual(['trick', [name]]);
      expect(r.said, name).toContainEqual(['clean', [name]]);
      expect(r.said.map((s) => s[0]), name).not.toContain('badland');
      expect(r.boost, name).toBeGreaterThan(0.3);
    }
    const flop = await jump(page, 'right:1,drift:1', 9);
    expect(flop.said.map((s) => s[0])).toContain('badland');
    // and nothing of it is left for the next jump
    const next = await jump(page, 'up:1', 9);
    expect(next.said.map((s) => s[0])).not.toContain('clean');
    // the flop cost speed
    expect(flop.low).toBeLessThan(next.low);
  });
});

test.describe('Drift alone: the start screen', { tag: ['@demo', '@drift'] }, () => {
  test.beforeEach(() => { test.setTimeout(120_000); });
  const map = (page: Page) => js<string>(page, 'H.info().map');
  const said = (page: Page, what: string) => js<number>(page, `said.filter(s=>s[0]==='${what}').length`);
  const on = (page: Page) => js<string | undefined>(page, "document.getElementById('h').shadowRoot.activeElement?.closest('button')?.textContent.trim()");
  const button = (page: Page, name: string) => page.locator('#h').getByRole('button', { name, exact: true });
  const Q = "{title:'alpha needs you',text:'Claude asks.'}";

  test('it opens there, with the last map chosen, and builds nothing', async ({ page }) => {
    const errors = await alone(page, "{last:'storm',best:{fjord:61.5}}");
    expect(await js(page, '[H.info().state,H.info().map,H.info().drawn]')).toEqual(['start', 'storm', 0]);
    await expect(page.locator('#h #start [data-id=fjord] small')).toHaveText('Best lap 1:01.50');
    await expect(page.locator('#h #start [data-id=storm] small')).toHaveText('No lap yet');
    await alone(page, "{last:'atlantis'}");
    expect(await map(page)).toBe('fjord');
    expect(errors).toEqual([]);
  });

  test('arrows choose, Enter races, Esc leaves, Tab stays inside', async ({ page }) => {
    const errors = await alone(page);
    const seen = [await map(page)];
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) { await page.keyboard.press(k); seen.push(await map(page)); }
    expect(seen).toEqual(['fjord', 'lagoon', 'storm', 'fjord', 'storm']);
    const names = new Set<string | undefined>();
    for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); names.add(await on(page)); }
    expect(names.size).toBe(7);
    expect(names.has(undefined)).toBe(false);
    await page.keyboard.press('Escape');
    expect(await said(page, 'left')).toBe(1);
    await page.locator('#h #start [data-id=storm]').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
    expect(await map(page)).toBe('storm');
    expect(errors).toEqual([]);
  });

  test('a click chooses, a second click races; a map picked for the user is another one', async ({ page }) => {
    await alone(page);
    for (let i = 0; i < 6; i++) {
      const was = await map(page);
      await button(page, 'Pick a map for me').click();
      expect(await map(page)).not.toBe(was);
    }
    await page.locator('#h #start [data-id=lagoon]').click();
    expect([await state(page), await map(page)]).toEqual(['start', 'lagoon']);
    await page.locator('#h #start [data-id=lagoon]').click();
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
  });

  test('Enter held down starts one race and does not skip its opening card', async ({ page }) => {
    await alone(page);
    await page.keyboard.down('Enter');
    await expect.poll(async () => { await page.keyboard.down('Enter'); return state(page); }, { timeout: 30_000, intervals: [50] }).toBe('race');
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    expect(await js<number>(page, 'H.info().clock')).toBeLessThan(-3.65);
    await page.keyboard.up('Enter');
    await page.keyboard.press('Enter');
    expect(await js<number>(page, 'H.info().clock')).toBeGreaterThan(-3.65);
    expect(await js<number>(page, "said.filter(s=>s[0]==='log'&&s[1]==='started').length")).toBe(1);
  });

  test('a question shows over it, and Not now leads back to it', async ({ page }) => {
    const errors = await alone(page, "{last:'lagoon'}");
    await js(page, `H.ask(${Q})`);
    expect(await state(page)).toBe('ask');
    await expect(page.locator('#h #ask p')).toHaveText('Claude asks.');
    await button(page, 'Not now').click();
    expect([await state(page), await map(page), await said(page, 'raceOn')]).toEqual(['start', 'lagoon', 1]);
    await page.keyboard.press('ArrowRight');
    expect(await map(page)).toBe('storm');
    // answered elsewhere, and closed
    await js(page, `H.ask(${Q});H.ask(null)`);
    await button(page, 'Close').click();
    expect(await state(page)).toBe('start');
    expect(errors).toEqual([]);
  });

  test('Choose another map drops the race, also with a question on its heels', async ({ page }) => {
    const errors = await race(page, 'storm');
    await page.keyboard.press('Escape');
    await js(page, `document.getElementById('h').shadowRoot.querySelector('#pause [data-a=maps]').click();H.ask(${Q})`);
    expect(await state(page)).toBe('ask');
    await button(page, 'Not now').click();
    expect(await js(page, '[H.info().state,H.info().map,H.info().clock]')).toEqual(['start', 'storm', null]);
    await js(page, "H.test.race('lagoon')");
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
    await js(page, 'H.test.finish()');
    await button(page, 'Choose another map').click();
    expect([await state(page), await map(page)]).toEqual(['start', 'lagoon']);
    expect(errors).toEqual([]);
  });

  test('other weapons, the same map again: the race has the new ones', async ({ page }) => {
    await alone(page, "{kind:'silly'}");
    const drawn = () => js<string>(page, "document.getElementById('h').shadowRoot.querySelector('#deal').dataset.kind");
    for (const [name, kind] of [['Silly', 'silly'], ['Awesome', 'wild']]) {
      await button(page, name).first().click();
      await js(page, "H.test.race('fjord')");
      await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
      await expect(page.locator('#h #deal')).toBeVisible();
      expect(await drawn()).toBe(kind);
      await page.keyboard.press('Escape');
      await button(page, 'Choose another map').click();
    }
  });

  test('on hold and back: the same map, and Enter rests only when somebody else brings it back', async ({ page }) => {
    await alone(page, "{last:'storm'}");
    await js(page, 'H.hold();H.back(true)');
    await page.keyboard.press('Enter');
    expect([await state(page), await map(page)]).toEqual(['start', 'storm']);
    await js(page, 'H.hold();H.back()');
    await page.keyboard.press('Enter');
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe('race');
  });

  test('without 3D graphics: the card says so, and its button leaves', async ({ page }) => {
    await alone(page);
    await js(page, 'HTMLCanvasElement.prototype.getContext=()=>null;H.test.race()');
    await expect.poll(() => state(page), { timeout: 30_000 }).toBe('fail');
    await button(page, 'Leave').click();
    expect(await said(page, 'left')).toBe(1);
  });

  for (const [width, height] of [[640, 420], [390, 844], [1280, 480]]) {
    test(`${width} x ${height}: every button can be reached`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await alone(page);
      for (const id of ['storm', 'lagoon', 'fjord']) {
        await page.locator(`#h #start [data-id=${id}]`).click();
        expect(await map(page)).toBe(id);
      }
      // it does not move sideways, whatever lies outside its edge
      expect(await js(page, "(e=>{e.scrollLeft=99;return e.scrollLeft;})(document.getElementById('h').shadowRoot.querySelector('#start'))")).toBe(0);
      await button(page, 'Back to the board').click();
      expect(await said(page, 'left')).toBe(1);
      await button(page, 'Race').click();
      await expect.poll(() => state(page), { timeout: 30_000 }).not.toBe('start');
    });
  }
});
