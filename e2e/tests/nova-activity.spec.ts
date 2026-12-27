import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * What Nova AI did (round 47 A, mockups/round47/a-beside.html; the user, 2026-12-08): "What Nova AI did" in Nova AI's right-click
 * menu opens a glass panel on the right side of the board, in the cockpit's place (the user, 2026-12-13: not beside
 * Nova AI; left of the cockpit when both are open). Per user turn: what she heard, her reply, each tool call in plain words with its
 * result (done, needs your approval with the phrase, failed with the answer's error) and the marks "Nudged to act" (the
 * Rust guard's 'nudged' event) and "Mic paused" (the 'paused' and 'resumed' notices). This talk and the last; Copy (plain
 * text), Clear (asks first), a dashed "Undo later" on a move, copy, rename or delete that worked. Memory only: nothing
 * in localStorage or the log. Fake turns go through the page's own event handler (novaEvent), as Rust sends them; the
 * tools' answers come from a stand-in novaRunTool, so nothing real runs. The demo also fills it from its scripted talk.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const ev = (page: Page, m: Record<string, unknown>) => js(page, `novaEvent(__id,${JSON.stringify(m)});true`);
const settle = (page: Page) => js(page, 'NOVA_TQ.then(()=>true)');
const panel = (page: Page) => page.locator('#surface > .nd');

/** Nova AI shown, nothing kept from before, a fake live session (a new talk) whose tool answers come from __tr. */
async function begin(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await js(
    page,
    'closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();ndClose();ND.talks=[];SET.nova=true;SET.novaCaps=true;novaShow(true);novaFlyEnd();' +
      'window.__tr={};if(!window.__rt){window.__rt=novaRunTool;novaRunTool=async(n)=>__tr[n]??{ok:true};}' +
      'if(!window.__ta){window.__ta=novaToolAnswer;novaToolAnswer=()=>{};}' +
      "window.__clip=null;if(navigator.clipboard)navigator.clipboard.writeText=t=>{__clip=t;return Promise.resolve()};true",
  );
  await newTalk(page);
}
/** A new talk: the app's session number, or the demo's talk number. */
const newTalk = (page: Page) => js(page, 'NOVA.live=true;window.__id=++NOVA.sess;if(!IN_TAURI)ND.demoN++;true');
async function putBack(page: Page) {
  if (page.isClosed()) return;
  await js(
    page,
    'if(window.__hold){window.__hold({ok:true});delete window.__hold;}if(window.__rt){novaRunTool=window.__rt;delete window.__rt;}if(window.__ta){novaToolAnswer=window.__ta;delete window.__ta;}' +
      "NOVA.live=false;ndClose();ND.talks=[];closeMenu(true);if(CK.panel)ckPanel(false,true);NOVA.sig=(SET.nova!==false)+'|'+(SET.novaShow!==false);NOVA.auto=true;novaApply();novaFlyEnd();true",
  );
}

/** One talk as Rust would send it: a mishearing that failed, an approval asked and given, a mic pause, a nudged Hebrew turn, small talk. */
async function talk(page: Page) {
  await js(
    page,
    "__tr.open_claude={error:'No project called \"help\" in C:\\\\Code'};__tr.open_terminal={ok:true};" +
      "__tr.files={needs_approval:true,phrase:'I approve deleting old.log',said:'Ask.'};true",
  );
  await ev(page, { t: 'heard', text: 'open cloud', done: false });
  await ev(page, { t: 'heard', text: 'open cloud in help', done: true });
  await ev(page, { t: 'tool', id: 'c1', name: 'open_claude', args: { project: 'help' } });
  await settle(page);
  await ev(page, { t: 'said', text: "I couldn't find", done: false });
  await ev(page, { t: 'said', text: "I couldn't find a project called help.", done: true });

  await ev(page, { t: 'heard', text: 'delete old.log', done: true });
  await ev(page, { t: 'tool', id: 'c2', name: 'files', args: { action: 'delete', items: ['old.log'] } });
  await settle(page);
  await ev(page, { t: 'said', text: 'Say I approve deleting old.log.', done: true });

  await js(page, '__tr.files={ok:true};true');
  await ev(page, { t: 'heard', text: 'I approve deleting old.log', done: true });
  await ev(page, { t: 'tool', id: 'c3', name: 'files', args: { action: 'delete', items: ['old.log'] } });
  await settle(page);
  await ev(page, { t: 'said', text: 'Done.', done: true });

  await ev(page, { t: 'notice', kind: 'paused', text: 'Microphone paused while Nova is in the background.' });
  // the pause shows beside NOVA AI in the top bar, never as a caption under Nova AI
  const note = page.locator('#nova-ai .nmic');
  await expect(note).toHaveText('Mic paused until you come back');
  await expect(note).toHaveClass(/(^|\s)on(\s|$)/);
  expect(await js(page, `[...document.querySelectorAll('.nova-cap,.nova-capdock')].some(e=>/paused/i.test(e.textContent))`)).toBe(false);
  await ev(page, { t: 'notice', kind: 'resumed', text: 'Listening again.' });
  await expect(note).toHaveText('Listening');
  await expect(note).not.toHaveClass(/(^|\s)on(\s|$)/, { timeout: 5_000 });

  await ev(page, { t: 'heard', text: 'תפתח לי טרמינל בדאגי', done: true });
  await ev(page, { t: 'said', text: 'אני לא יכולה.', done: true });
  await ev(page, { t: 'nudged' });
  await ev(page, { t: 'tool', id: 'c4', name: 'open_terminal', args: { project: 'dagi' } });
  await settle(page);
  await ev(page, { t: 'said', text: 'פתחתי טרמינל ב-dagi.', done: true });

  await ev(page, { t: 'heard', text: 'how are you', done: true });
  await ev(page, { t: 'said', text: 'Doing great, thanks.', done: true });
}

/** Opens it from Nova AI's menu (on NOVA AI): the item says this talk's turns. */
async function openFromMenu(page: Page, turns: string) {
  await js(page, "novaMenu(240,240,'btn');true");
  await expect(page.locator('.menu.on')).toBeVisible();
  const it = page.locator('.menu.on .mi').filter({ has: page.locator('.nm', { hasText: /^What Nova AI did$/ }) });
  await expect(it.locator('.sub')).toHaveText(turns);
  await it.click();
  await expect(panel(page)).toBeVisible();
  // it slides out: the pre state goes after two frames
  await expect.poll(() => js<boolean>(page, "ND.el&&!ND.el.classList.contains('pre')")).toBe(true);
}

bodies.push(['the turns of a talk: heard, the calls in plain words with their results, the marks, Hebrew right to left', async (page, errors) => {
  await begin(page);
  await talk(page);
  await openFromMenu(page, '5 turns');
  const p = panel(page);
  await expect(p.locator('.nd-turn')).toHaveCount(5);
  await expect(p.locator('.nd-sum')).toHaveText('5 turns, 1 failed, 1 asked approval');
  await expect(p.locator('.nd-seg [role=tab]')).toHaveCount(1);
  await expect(p.locator('.nd-seg [aria-selected=true]')).toContainText('This talk');
  await expect(p.locator('.nd-seg .live')).toHaveCount(1);

  const t = p.locator('.nd-turn');
  // a mishearing that failed, with the answer's error
  await expect(t.nth(0).locator('.nd-you .q')).toHaveText('open cloud in help');
  await expect(t.nth(0).locator('.nd-tool.fail .nm')).toHaveText('Open Claude: help');
  await expect(t.nth(0).locator('.nd-tool.fail .why')).toHaveText('No project called "help" in C:\\Code');
  await expect(t.nth(0).locator('.nd-say')).toHaveText("NOVAI couldn't find a project called help.");
  // the approval asked, then given: done, approved by you, the dashed Undo that does nothing yet
  await expect(t.nth(1).locator('.nd-tool.ask .why')).toHaveText('Waiting for you to say "I approve deleting old.log"');
  await expect(t.nth(2).locator('.nd-tool.ok .nm')).toHaveText('Delete to Recycle Bin: old.log');
  await expect(t.nth(2).locator('.nd-tool.ok .why')).toHaveText('Approved by you');
  await expect(t.nth(2).locator('.undo')).toHaveAttribute('aria-disabled', 'true');
  await expect(t.nth(2).locator('.undo')).toContainText('Undo later');
  // the mic pause line, with its time
  await expect(p.locator('.nd-ev')).toHaveCount(1);
  await expect(p.locator('.nd-ev')).toContainText(/Mic paused for \d+ s/);
  await expect(p.locator('.nd-ev')).toContainText('Nova was not in front');
  // the nudged Hebrew turn: both of her replies, right to left; English stays left to right
  await expect(t.nth(3).locator('.rs.nudge')).toHaveText('Nudged to act');
  await expect(t.nth(3).locator('.nd-tool.ok .nm')).toHaveText('Open terminal: dagi');
  await expect(t.nth(3).locator('.nd-say')).toContainText('אני לא יכולה. פתחתי טרמינל ב-dagi.');
  expect(await js(page, "[...ND.el.querySelectorAll('.nd-turn')].map(a=>a.querySelector('.nd-you').matches(':dir(rtl)'))")).toEqual([false, false, false, true, false]);
  expect(await js<boolean>(page, "ND.el.querySelectorAll('.nd-turn')[3].querySelector('.nd-say').matches(':dir(rtl)')")).toBe(true);
  // small talk: no action
  await expect(t.nth(4).locator('.nd-no')).toHaveText('No action, just talk');
  await expect(p.locator('.nd-f .mem')).toHaveText('Kept in memory only: never written to disk or the log, and gone when Nova closes.');

  // live: a new turn while it is open is added as its own row (and a call in it shows Running until it answers)
  await js(page, '__tr.list_projects=new Promise(r=>{window.__hold=r});true');
  await ev(page, { t: 'heard', text: 'what projects do I have', done: true });
  await ev(page, { t: 'tool', id: 'c5', name: 'list_projects', args: {} });
  await expect(t).toHaveCount(6);
  await expect(t.nth(5).locator('.nd-tool .rs')).toHaveText('Running');
  // the talk ends: the call still running is called off, an end line
  await ev(page, { t: 'ended', reason: 'goodbye' });
  await expect(t.nth(5).locator('.nd-tool.fail .why')).toHaveText('Called off: the talk ended');
  await expect(p.locator('.nd-ev').last()).toContainText('You said goodbye');
  await expect(p.locator('.nd-seg .live')).toHaveCount(0);
  // its late answer changes nothing (the call was called off; the queue goes on)
  await js(page, 'window.__hold({ok:true});true');
  await settle(page);
  await expect(t.nth(5).locator('.nd-tool.fail')).toHaveCount(1);
  // no dashes or emojis in what it says
  expect(await p.innerText()).not.toMatch(/[–—\u{1F300}-\u{1FAFF}]/u);
  expect(errors).toEqual([]);
}]);

bodies.push(['Copy is plain text for a bug report; This talk and Last talk; Clear asks first; Esc closes', async (page, errors) => {
  await begin(page);
  await talk(page);
  await openFromMenu(page, '5 turns');
  const p = panel(page);
  await p.locator('[data-nd-a=copy]').click();
  await expect(p.locator('[data-nd-a=copy] .lbl')).toHaveText('Copied');
  const txt = await js<string>(page, '__clip');
  expect(txt).toMatch(/^Nova AI, this talk \(started \d\d:\d\d, still on\)\n/);
  expect(txt).toMatch(/\d\d:\d\d:\d\d {2}Heard: "open cloud in help"\n {10}Open Claude: help \(open_claude\) - failed: No project called "help" in C:\\Code\n {10}Said: "I couldn't find a project called help\."/);
  expect(txt).toContain('Delete to Recycle Bin: old.log (files) - needs your approval: Waiting for you to say "I approve deleting old.log"');
  expect(txt).toContain('Delete to Recycle Bin: old.log (files) - done: Approved by you');
  expect(txt).toMatch(/\[Mic paused for \d+ s: Nova was not in front\]/);
  expect(txt).toContain('[nudged to act]');
  expect(txt).toContain('Heard: "how are you"\n          (no action)');
  expect(txt).not.toMatch(/[–—]/);

  // a second talk: the first becomes the last talk
  await ev(page, { t: 'ended', reason: 'stopped' });
  await newTalk(page);
  await ev(page, { t: 'heard', text: 'open a terminal in nova', done: true });
  await ev(page, { t: 'tool', id: 'd1', name: 'open_terminal', args: { project: 'nova' } });
  await settle(page);
  await expect(p.locator('.nd-seg [role=tab]')).toHaveCount(2);
  await expect(p.locator('.nd-seg [role=tab]').nth(0)).toContainText('This talk');
  await expect(p.locator('.nd-seg [role=tab]').nth(1)).toContainText('Last talk');
  await expect(p.locator('.nd-turn')).toHaveCount(1);
  await expect(p.locator('.nd-sum')).toHaveText('1 turn');
  await p.locator('.nd-seg [role=tab]').nth(1).click();
  await expect(p.locator('.nd-seg [role=tab]').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(p.locator('.nd-turn')).toHaveCount(5);
  await expect(p.locator('.nd-ev').last()).toContainText('You ended it');
  // a new event of this talk while the last one shows leaves the last one as it is
  await ev(page, { t: 'heard', text: 'thanks', done: true });
  await expect(p.locator('.nd-turn')).toHaveCount(5);
  await p.locator('[data-nd-a=copy]').click();
  await expect.poll(() => js<string>(page, '__clip')).toMatch(/^Nova AI, last talk \(started \d\d:\d\d, ended \d\d:\d\d\)/);
  await p.locator('.nd-seg [role=tab]').nth(0).click();
  await expect(p.locator('.nd-turn')).toHaveCount(2);

  // Clear asks first; Keep keeps both
  await p.locator('[data-nd-a=clear]').click();
  await expect(p.locator('.confirm.on')).toContainText('Clear both talks?');
  await p.locator('[data-nd-a=no]').click();
  await expect(p.locator('.confirm.on')).toHaveCount(0);
  await expect(p.locator('.nd-turn')).toHaveCount(2);
  await p.locator('[data-nd-a=clear]').click();
  await p.locator('[data-nd-a=yes]').click();
  await expect(p.locator('.nd-empty')).toContainText('Nothing here yet');
  // the talk still on keeps going, empty; the last one is gone
  expect(await js(page, 'ND.talks.map(t=>[t.live,t.items.length])')).toEqual([[true, 0]]);
  await ev(page, { t: 'heard', text: 'still here', done: true });
  await expect(p.locator('.nd-turn')).toHaveCount(1);

  // Esc in it closes it (it slides back, then goes)
  await p.locator('.nd-b').focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  expect(await js(page, 'ND.el')).toBeNull();
  // the X closes it too
  await js(page, 'ndOpen();true');
  await p.locator('[data-nd-a=x]').click();
  await expect(panel(page)).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['memory only: nothing of a talk in localStorage or the log; the log has counts', async (page, errors) => {
  await begin(page);
  await talk(page);
  await openFromMenu(page, '5 turns');
  await panel(page).locator('[data-nd-a=copy]').click();
  await expect(panel(page).locator('[data-nd-a=copy] .lbl')).toHaveText('Copied');
  const stored = await js<string>(page, 'JSON.stringify(Object.entries(localStorage))');
  const logged = await js<string>(page, 'log.text()');
  for (const s of ['open cloud', 'old.log', 'דאגי', 'how are you', 'Doing great', 'No project called', 'I approve deleting', 'Delete to Recycle Bin', 'Mic paused']) {
    expect(stored).not.toContain(s);
    expect(logged).not.toContain(s);
  }
  expect(logged).toMatch(/activity opened/);
  expect(logged).toMatch(/activity copied/);
  expect(errors).toEqual([]);
}]);

bodies.push(['opens on the right in the cockpit\'s place wherever Nova AI is (or is not); left of the cockpit when both are open', async (page, errors) => {
  await begin(page);
  await talk(page);
  const rect = (sel: string) =>
    js<{ l: number; t: number; r: number; b: number; w: number }>(
      page,
      `(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return{l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width}})()`,
    );
  // two frames, and the slide done (no transform left)
  const still = async () => {
    await expect.poll(() => js<boolean>(page, "ND.el&&!ND.el.classList.contains('pre')&&['none','matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(ND.el).transform)")).toBe(true);
  };
  // Nova AI at the far left: the old rule put it on her right
  await js(page, 'NOVA.x=0;NOVA.y=300;novaClampAll(true);true');
  await openFromMenu(page, '5 turns');
  await still();
  const here = await rect('#surface > .nd');
  // the cockpit's own place (open at once, no slide)
  await js(page, 'ckPanel(true,true);true');
  await expect.poll(() => js<boolean>(page, "(()=>{const e=document.getElementById('ck-panel');return e.classList.contains('on')&&!e.classList.contains('now')&&['none','0px'].includes(getComputedStyle(e).translate)&&['none','1'].includes(getComputedStyle(e).scale)})()")).toBe(true);
  const ck = await rect('#ck-panel');
  // the cockpit open too: this one stands left of it, with a gap, and the cockpit is not covered
  await expect.poll(async () => (await rect('#surface > .nd')).r).toBeLessThanOrEqual(ck.l - 8);
  const both = await rect('#surface > .nd');
  expect(ck.l - both.r).toBeLessThan(20);
  expect(Math.abs(both.t - ck.t)).toBeLessThan(1.5);
  expect(Math.abs(both.b - ck.b)).toBeLessThan(1.5);
  expect(Math.abs(both.w - ck.w)).toBeLessThan(1.5);
  // the cockpit closed again: it takes the cockpit's place, same top, bottom, right edge and width
  await js(page, 'ckPanel(false,true);true');
  await expect.poll(async () => Math.abs((await rect('#surface > .nd')).r - ck.r)).toBeLessThan(1.5);
  const alone = await rect('#surface > .nd');
  expect(Math.abs(alone.t - ck.t)).toBeLessThan(1.5);
  expect(Math.abs(alone.b - ck.b)).toBeLessThan(1.5);
  expect(Math.abs(alone.w - ck.w)).toBeLessThan(1.5);
  expect(Math.abs(alone.l - here.l)).toBeLessThan(1.5);
  // Nova AI moved to the bottom right, then hidden: the same place every time
  for (const mv of ['NOVA.x=board.clientWidth-200;NOVA.y=board.clientHeight-200;novaClampAll(true);true', 'novaShow(false);novaFlyEnd();true', 'novaShow(true);novaFlyEnd();true']) {
    await js(page, mv);
    await page.waitForTimeout(120);
    await still();
    const r = await rect('#surface > .nd');
    expect(Math.abs(r.l - alone.l) + Math.abs(r.t - alone.t) + Math.abs(r.r - alone.r) + Math.abs(r.b - alone.b)).toBeLessThan(2);
  }
  // it still slides in from the right, the round's own motion
  expect(await js<string>(page, "getComputedStyle(ND.el).transitionProperty+'|'+getComputedStyle(ND.el).transitionDuration")).toBe('opacity, transform|0.22s, 0.32s');
  expect(errors).toEqual([]);
}]);

bodies.push(['sent, not confirmed: an unverified answer; a link the watchdog resumed: the note beside NOVA AI and a line', async (page, errors) => {
  await begin(page);
  // the answer as novaResult passes it on: ok, marked unverified
  await js(page, "__tr.send_to_claude={ok:true,unverified:true,said:'Sent to Claude in dagi, but Nova did not see it start.'};true");
  expect(await js(page, "novaResult({ok:true,unverified:true,said:'x'})")).toEqual({ ok: true, unverified: true, said: 'x' });
  await ev(page, { t: 'heard', text: 'tell claude in dagi to run the tests', done: true });
  await ev(page, { t: 'tool', id: 'u1', name: 'send_to_claude', args: { target: 'dagi', instructions: 'run the tests' } });
  await settle(page);
  await ev(page, { t: 'said', text: "Sent, but I can't see it start.", done: true });
  // the stall watchdog's notice: beside NOVA AI (never a caption), then gone
  await ev(page, { t: 'notice', kind: 'reconnected', text: 'Reconnected. Say that again' });
  const note = page.locator('#nova-ai .nmic');
  await expect(note).toHaveText('Reconnected. Say that again');
  await expect(note).toHaveClass(/(^|\s)on(\s|$)/);
  expect(await js(page, `[...document.querySelectorAll('.nova-cap,.nova-capdock')].some(e=>/Reconnected/.test(e.textContent))`)).toBe(false);
  await expect(note).not.toHaveClass(/(^|\s)on(\s|$)/, { timeout: 6_000 });
  await openFromMenu(page, '1 turn');
  const p = panel(page);
  await expect(p.locator('.nd-tool.sent .rs')).toHaveText('Sent, not confirmed');
  await expect(p.locator('.nd-tool.sent .why')).toHaveText('Nova could not see it take effect');
  await expect(p.locator('.nd-ev')).toContainText('Reconnected');
  await expect(p.locator('.nd-ev')).toContainText('Google stopped answering; say it again');
  expect(errors).toEqual([]);
}]);

test.describe('What Nova AI did (app)', { tag: ['@app', '@nova'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => putBack(app.page));
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe('What Nova AI did (demo)', { tag: ['@demo', '@nova'] }, () => {
  test.afterEach(async ({ preview }) => putBack(preview.page));
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test("the demo's scripted talk fills it: its turns, the call it shows and its end", async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, 'typeof NOVA==="object"&&NOVA.ready')).toBe(true);
    await js(page, 'if(NOVA.demo)novaDemo();ndClose();ND.talks=[];SET.nova=true;novaShow(true);novaFlyEnd();novaDemo();true');
    // step through the script (each step ends at once)
    for (let i = 0; i < 50; i++) {
      const at = await js<number>(page, 'NOVA.demo?(NOVA.demo.end=0,NOVA.demo.i):-9');
      if (at === -9) break;
      await expect.poll(() => js<number>(page, 'NOVA.demo?NOVA.demo.i:-9')).not.toBe(at);
    }
    expect(await js(page, 'NOVA.demo')).toBeNull();
    await js(page, 'ndOpen();true');
    const p = panel(page);
    // seven turns, slice 3's digest turn (round 67 F), slice 4's error and What Claude did turns, then slice 5's plan and
    // command turns, slice 6's hand-off task turn, then Claude's limits at the end
    await expect(p.locator('.nd-turn')).toHaveCount(14);
    await expect(p.locator('.nd-turn').nth(7).locator('.nd-you')).toContainText('What happened while I was away?');
    await expect(p.locator('.nd-turn').nth(8).locator('.nd-you')).toContainText("What's this error in orbit-api?");
    await expect(p.locator('.nd-turn').nth(9).locator('.nd-you')).toContainText('What did Claude do in nebula-app?');
    await expect(p.locator('.nd-turn').nth(10).locator('.nd-you')).toContainText('Get nebula-app ready for review.');
    await expect(p.locator('.nd-turn').nth(11).locator('.nd-you')).toContainText('Run git status in orbit-api.');
    await expect(p.locator('.nd-turn').nth(12).locator('.nd-you')).toContainText('Open Claude in nebula-app, ask it to tidy the rate limiter, and tell me when it is done.');
    await expect(p.locator('.nd-turn').nth(12).locator('.nd-tool.ok .nm')).toHaveText('Open Claude: nebula-app, with a request');
    await expect(p.locator('.nd-turn').last().locator('.nd-you')).toContainText('How much of my 5-hour limit is left?');
    await expect(p.locator('.nd-turn').last().locator('.nd-tool.ok .nm')).toHaveText("Claude's limits");
    await expect(p.locator('.nd-turn').nth(1).locator('.nd-tool.ok .nm')).toHaveText('Send to Claude: nova');
    expect(await js<boolean>(page, "ND.el.querySelectorAll('.nd-turn')[1].querySelector('.nd-you').matches(':dir(rtl)')")).toBe(true);
    await expect(p.locator('.nd-ev').last()).toContainText('The demo talk ended');
    await js(page, 'ndClose();ND.talks=[];true');
    expect(preview.consoleErrors).toEqual([]);
  });
});
