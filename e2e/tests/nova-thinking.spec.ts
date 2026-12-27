import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova AI's thinking pill (round 79 C, mockups/round79/c-step-line.html; the user, 2026-12-16). While Nova AI thinks or one
 * of her tools runs (Rust's states 'thinking' and 'working') a glass pill above her ball (.nova-think, part 652) says the
 * step: "Thinking", the tool's fixed words (NTK_STEPS), the seconds from NTK_SEC on. Hidden, it sits with the captions
 * under NOVA AI (.nova-capdock) and her ring button (novaRingEl) gets .nova-thinking. It goes on her voice, listening,
 * rest or the talk's end, and never shows outside a talk (or the demo's scripted one).
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function novaReady(page: Page, shown: boolean) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, `closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();SET.nova=true;novaShow(${shown});novaSetState('resting');NAP.apr=null;true`);
  await expect.poll(() => js<boolean>(page, `!NOVA.fly&&${shown ? '!!NOVA.el&&!NOVA.el.hidden' : '(!NOVA.el||NOVA.el.hidden)'}`), { timeout: 5_000 }).toBe(true);
}
/** A talk as the page sees it: live, its own session number; the answers to tool calls are caught, not sent. */
const talk = (page: Page) =>
  js(page, "window.__ans=[];if(!window.__ta)window.__ta=novaToolAnswer;novaToolAnswer=(id,r)=>{__ans.push([id,r])};NOVA.live=true;window.__id=++NOVA.sess;true");
const endTalk = (page: Page) => js(page, "NOVA.live=false;novaSetState('resting');if(window.__ta){novaToolAnswer=window.__ta;delete window.__ta;}true");
const ev = (page: Page, m: Record<string, unknown>) => js(page, `novaEvent(__id,${JSON.stringify(m)});true`);
type Pill = { on: boolean; text: string; work: boolean; home: string };
const pill = (page: Page) =>
  js<Pill | null>(
    page,
    "(e=>e?{on:e.classList.contains('on'),text:e.textContent,work:e.classList.contains('work'),home:e.parentNode===NOVA.el?'nova':e.parentNode===NOVA.capDock?'dock':'none'}:null)(document.querySelector('.nova-think'))",
  );

const bodies: [string, (page: Page, errors: string[]) => Promise<void>][] = [];

bodies.push(['thinking shows the pill above her ball; a tool names its step; her voice takes it away', async (page, errors) => {
  await novaReady(page, true);
  // outside a talk the state alone shows nothing
  await js(page, "novaSetState('thinking');novaSetState('resting');true");
  expect((await pill(page))?.on ?? false).toBe(false);
  await talk(page);
  try {
    await ev(page, { t: 'state', s: 'listening' });
    await ev(page, { t: 'state', s: 'thinking' });
    expect(await pill(page)).toEqual({ on: true, text: 'Thinking', work: false, home: 'nova' });
    // above the ball: its bottom over the ball's middle
    expect(await js<boolean>(page, "(()=>{const p=document.querySelector('.nova-think').getBoundingClientRect(),b=NOVA.el.getBoundingClientRect();return p.bottom<b.top+b.height/2})()")).toBe(true);
    // a call: its fixed words at once, violet while it runs, Thinking again once answered
    await ev(page, { t: 'tool', id: 't1', name: 'list_windows', args: {} });
    expect(await pill(page)).toEqual({ on: true, text: 'Looking at the windows', work: true, home: 'nova' });
    await ev(page, { t: 'state', s: 'working' });
    expect((await pill(page))?.text).toBe('Looking at the windows');
    await expect.poll(() => js<number>(page, "__ans.filter(a=>a[0]==='t1').length")).toBe(1);
    await ev(page, { t: 'state', s: 'thinking' });
    expect(await pill(page)).toEqual({ on: true, text: 'Thinking', work: false, home: 'nova' });
    // the seconds from NTK_SEC on
    await js(page, 'NTK.t0-=9000;ntkTick();true');
    expect((await pill(page))?.text).toBe('Thinking9 s');
    // her voice: gone
    await ev(page, { t: 'state', s: 'speaking' });
    expect((await pill(page))?.on).toBe(false);
    // a new stretch starts the count again
    await ev(page, { t: 'state', s: 'thinking' });
    expect((await pill(page))?.text).toBe('Thinking');
  } finally {
    await endTalk(page);
  }
  expect((await pill(page))?.on).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['the words are fixed per tool, never from the call', async (page, errors) => {
  await novaReady(page, true);
  const words = await js<string[]>(
    page,
    "[ntkWords('nova_tool',{tool:'web_search'}),ntkWords('show',{kind:'news'}),ntkWords('show',{kind:'answer'}),ntkWords('show',{kind:'pad'}),ntkWords('show',{}),ntkWords('nova_tool',{tool:'whatever'}),ntkWords('no_such_tool',{text:'secret words'}),ntkWords('send_to_claude',{text:'secret words'})]",
  );
  expect(words).toEqual(['Searching the web', 'Opening the Web card', 'Opening the Web card', 'Opening the To-dos card', 'Opening the card', 'Working on it', 'Working on it', 'Sending it to Claude']);
  expect(errors).toEqual([]);
}]);

bodies.push(['hidden, the pill sits under NOVA AI and her button spins; the end takes both away', async (page, errors) => {
  await novaReady(page, false);
  await talk(page);
  try {
    await ev(page, { t: 'state', s: 'thinking' });
    expect(await pill(page)).toEqual({ on: true, text: 'Thinking', work: false, home: 'dock' });
    expect(await js<boolean>(page, "novaRingEl().classList.contains('nova-thinking')")).toBe(true);
    await ev(page, { t: 'state', s: 'listening' });
    expect((await pill(page))?.on).toBe(false);
    expect(await js<number>(page, "document.querySelectorAll('.nova-thinking').length")).toBe(0);
    // shown again mid-stretch: the pill goes back above her
    await ev(page, { t: 'state', s: 'thinking' });
    await js(page, 'novaShow(true);true');
    await expect.poll(() => js<boolean>(page, '!NOVA.fly&&!NOVA.el.hidden')).toBe(true);
    expect((await pill(page))?.home).toBe('nova');
    expect(await js<number>(page, "document.querySelectorAll('.nova-thinking').length")).toBe(0);
  } finally {
    await endTalk(page);
  }
  expect((await pill(page))?.on).toBe(false);
  expect(errors).toEqual([]);
}]);

test.describe('Nova AI thinking pill (app)', { tag: ['@app', '@nova'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe('Nova AI thinking pill (demo)', { tag: ['@demo', '@nova'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
  test("the demo's scripted talk shows Thinking, then its step; stopping it takes the pill away", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    await js(page, 'novaDemo();true');
    await expect.poll(async () => (await pill(page))?.text, { timeout: 8_000 }).toBe('Thinking');
    await expect.poll(async () => (await pill(page))?.text, { timeout: 12_000 }).toBe('Sending it to Claude');
    await js(page, 'novaDemo();true');
    expect((await pill(page))?.on).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });
});
