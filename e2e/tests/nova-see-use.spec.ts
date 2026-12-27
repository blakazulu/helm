import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards } from '../fixtures/deck';

/**
 * Nova AI sees and uses Nova (docs/superpowers/specs/2026-12-08-nova-sees-and-uses-app-design.md, pieces 1 and 2; the
 * user's goal, 2026-12-08: whatever the mouse and keyboard do inside Nova, Nova AI does too). see_app answers an outline
 * of the controls Nova shows, grouped by region, top layer first, each with a ref (b1, b2...) valid until the next
 * outline; never terminal text. use_app presses, types into, picks or toggles one control by ref or name; nothing
 * changed is ok + unverified. NOVA_PRESS_ASK and the answers to Nova's own question (but its Cancel) wait for the
 * user's spoken approval; NOVA_PRESS_NEVER is refused with its reason. The tests call novaRunTool directly, as Rust's
 * 'tool' event does, in the app and in the demo.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[]; needs_approval?: boolean; phrase?: string; unverified?: boolean; outline?: string; count?: number };
const run = (page: Page, name: string, args: unknown) => js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
const see = async (page: Page, where?: string) => {
  const r = await run(page, 'see_app', where ? { where } : {});
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.outline!;
};
const use = (page: Page, args: Record<string, unknown>) => run(page, 'use_app', args);
/** The user's words as Rust's 'heard' event brings them, once Nova AI asked for them (as in nova-acts.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=a?a.at+500:now-1000;NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);treeSearch(false);NAP.apr=null;true');
}
/** Settings open at a section, at once. */
async function settingsAt(page: Page, sec: string) {
  await js(page, `closePrefs(true);PF.last=${JSON.stringify(sec)};openPrefs(null,true);true`);
  await expect.poll(() => js<string>(page, "PF.el?.classList.contains('on')?PF.cur:''")).toBe(sec);
}
/** A board with only n new terminals. */
async function terms(page: Page, n: number) {
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await js(page, `for(let i=0;i<${n};i++)newTerm();true`);
  await expect.poll(() => js<number>(page, 'hkOrder().filter(t=>t.term).length')).toBe(n);
}

bodies.push(['the catalog has see_app and use_app, short', async (page, errors) => {
  await ready(page);
  const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools(true)');
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  expect(by.see_app.description).toContain('Never terminal text');
  expect(by.use_app.parameters.properties.action.enum).toEqual(['press', 'type', 'pick', 'toggle', 'scroll', 'menu']);
  expect(by.use_app.parameters.properties.item.type).toBe('array');
  expect(by.use_app.parameters.properties.direction.enum).toEqual(['up', 'down', 'top', 'bottom']);
  expect(by.see_app.parameters.properties.folder.type).toBe('string');
  expect(by.use_app.parameters.required).toEqual(['action']);
  for (const t of ['see_app', 'use_app']) expect(JSON.stringify(by[t]).length, t).toBeLessThan(1_260);
  // the whole catalog stays under 25,000 characters (14,418 with these two on 2026-12-08, 14,833 with scroll and folder, 14,932 with menu, 15,349 with nova_tool and 16,000 with ship and 16,685 with scripts and 17,452 with media and 17,868 with the first map entries and 18,070 with reopen, terminal and git and 18,156 with replace_in_files on 2026-12-09; 16,971 with show on 2026-12-10, when the limit rose to 25,000 for Nova AI's cards; 17,717 with show's kinds pad, time, answer and news; 17,824 with digest (measured in the demo, 2026-12-10), 17,834 with the nova.chime key (measured in the demo, 2026-12-11), 18,271 with show's kinds error and claude (measured in the demo, 2026-12-11), 18,738 with plan and command (measured in the demo, 2026-12-11), 19,025 with task and when_free (measured in the demo, 2026-12-11), 19,224 with claude_usage and claude_model (measured in the demo, 2026-12-11))
  expect(JSON.stringify(tools).length).toBeLessThan(25_000);
  expect(errors).toEqual([]);
}]);

bodies.push(["the outline lists the top question's buttons first; Cancel answers at once, its other answer asks first", async (page, errors) => {
  await ready(page);
  await js(page, "window.__q=askChoice('Delete 2 files?','They go to the Recycle Bin.',[['cancel','Cancel'],['delete','Delete',true]]);true");
  await expect.poll(() => js<boolean>(page, "!!document.querySelector('.dlg.on')")).toBe(true);
  const o = await see(page);
  expect(o.split('\n')[0]).toBe('question "Delete 2 files?": [b1 Cancel] [b2 Delete]');
  // what is behind it is only named, with no refs
  expect(o.split('\n')[1]).toMatch(/^Behind the question \(answer it first\): .*the sidebar/);
  expect(o).not.toContain('[b3 ');
  // a control behind the question is not pressed
  expect(await use(page, { action: 'press', name: 'Collapse to rail' })).toEqual({ error: 'Nova is asking you something on screen. Answer it first.' });
  // Delete (by its ref) waits for the user's spoken approval; the question stays
  const d = await use(page, { action: 'press', ref: 'b2' });
  expect(d.needs_approval).toBe(true);
  expect(d.phrase).toBe('I approve answering Delete in the question');
  expect(await js<boolean>(page, "!!document.querySelector('.dlg.on')&&dialogOpen")).toBe(true);
  // Cancel runs at once
  expect(await use(page, { action: 'press', name: 'cancel' })).toEqual({ ok: true });
  expect(await js<string>(page, '__q')).toBe('cancel');
  await js(page, 'NAP.apr=null;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings: a switch with its state; toggle switches it, and says when it is so already', async (page, errors) => {
  await ready(page);
  await js(page, 'SET.lite=false;applySettings();true');
  await settingsAt(page, 'appearance');
  const o = await see(page);
  expect(o).toMatch(/^settings > Appearance: \[b1 field Search settings/);
  expect(o).toMatch(/\[b\d+ switch Reduce effects: off\]/);
  expect(o).toMatch(/\[b\d+ Appearance: current\]/);
  // by ref
  const ref = /\[(b\d+) switch Reduce effects: off\]/.exec(o)![1];
  expect(await use(page, { action: 'toggle', ref, on: true })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SET.lite')).toBe(true);
  expect(await see(page)).toMatch(/\[b\d+ switch Reduce effects: on\]/);
  expect(await use(page, { action: 'toggle', name: 'reduce effects', on: true })).toEqual({ ok: true, said: '"Reduce effects" is on already.' });
  // by name, flipped
  expect(await use(page, { action: 'toggle', name: 'Reduce effects' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SET.lite')).toBe(false);
  // a select by its option's name; a button is no switch
  expect((await use(page, { action: 'pick', name: 'Interface font', option: 'nothing like it' })).error).toBe('"Interface font" has no option "nothing like it".');
  expect(await use(page, { action: 'toggle', name: 'Close Settings' })).toEqual({ error: '"Close Settings" is not a switch.' });
  // Close Settings is a plain press
  expect(await use(page, { action: 'press', name: 'Close Settings' })).toEqual({ ok: true });
  await expect.poll(() => js<boolean>(page, '!PF.el')).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['a press on a toast button runs it', async (page, errors) => {
  await ready(page);
  await terms(page, 2);
  await js(page, "const [a,b]=hkOrder();hkShow(a);window.__b=b;ckNoteCard('done','Second one finished','',b);true");
  await expect.poll(() => js<boolean>(page, "!!document.querySelector('#ck-notes .ck-note.on')")).toBe(true);
  expect(await js<boolean>(page, 'front!==__b')).toBe(true);
  const o = await see(page);
  expect(o).toMatch(/^notifications: \[b1 Second one finished\]/m);
  expect(await use(page, { action: 'press', name: 'Second one finished' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'front===__b')).toBe(true);
  await expect.poll(() => js<number>(page, "document.querySelectorAll('#ck-notes .ck-note').length")).toBe(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['type into the sidebar search filters the folders', async (page, errors, w) => {
  await ready(page);
  await js(page, 'setHidden(false);setCollapsed(false);true');
  const want = w === 'app' ? 'beta' : 'orbit-api', other = w === 'app' ? 'alpha' : 'nebula-app';
  // the Fleet Deck's cards: the filter hides the projects it does not match
  await sideCards(page);
  const shown = () => js<string[]>(page, "[...document.querySelectorAll('#deck-list .row')].filter(r=>r.getClientRects().length).map(r=>r.querySelector('.nm').textContent)");
  await expect.poll(shown).toContain(other);
  // the search opens from its button, then the field of the same name takes the words
  expect(await use(page, { action: 'press', name: 'Find a project folder' })).toEqual({ ok: true });
  await expect.poll(() => js<boolean>(page, "!$('#tsearch').hidden")).toBe(true);
  expect(await see(page, 'sidebar')).toMatch(/\[b\d+ field Find a project folder = ""\]/);
  expect(await use(page, { action: 'type', name: 'Find a project folder', text: want.slice(0, 4) })).toEqual({ ok: true });
  // the filter lists the folders first (in the app a Rust call), so the other folder goes a moment later; the wanted
  // one was shown before the search too, so it is the other's going that says the filter is on
  await expect.poll(shown).not.toContain(other);
  expect(await shown()).toContain(want);
  expect(await see(page, 'sidebar')).toContain(`field Find a project folder = "${want.slice(0, 4)}"`);
  await js(page, 'treeSearch(false);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['a press that changes nothing is unverified', async (page, errors) => {
  await ready(page);
  await settingsAt(page, 'appearance');
  expect(await use(page, { action: 'press', name: 'Appearance' })).toEqual({ ok: true, unverified: true, said: 'Done, but nothing in Nova changed.' });
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['an ask-first button waits for the spoken approval, then runs', async (page, errors) => {
  await ready(page);
  await settingsAt(page, 'about');
  await js(page, 'SET.size=17;applySettings();true');
  expect(await see(page)).toMatch(/\[b\d+ Reset \(Reset to defaults\)\]/);
  const a = await use(page, { action: 'press', name: 'Reset' });
  expect(a.needs_approval).toBe(true);
  expect(a.phrase).toBe('I approve resetting Reset (Reset to defaults) in settings');
  expect(await js<number>(page, 'SET.size')).toBe(17);
  // not heard: the same call again does not run
  expect((await use(page, { action: 'press', name: 'Reset' })).error).toBe('I did not hear the approval. Ask the user to say: "I approve resetting".');
  expect(await js<number>(page, 'SET.size')).toBe(17);
  await heard(page, 'I approve resetting');
  expect(await use(page, { action: 'press', name: 'Reset' })).toEqual({ ok: true, said: 'Nova says: Settings reset to defaults' });
  expect(await js<number>(page, 'SET.size')).toBe(await js<number>(page, 'SET_DEFAULT.size'));
  await js(page, 'closePrefs(true);NAP.apr=null;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['a never button is refused with its reason; Nova AI never types into a terminal', async (page, errors) => {
  await ready(page);
  await js(page, 'SET.nova=true;true');
  await settingsAt(page, 'nova');
  expect(await use(page, { action: 'toggle', name: 'Nova AI on', on: false })).toEqual({ error: 'That turns Nova AI off; only you do that, in Settings > Nova AI.' });
  expect(await js<boolean>(page, 'SET.nova!==false')).toBe(true);
  await js(page, 'closePrefs(true);true');
  await terms(page, 1);
  expect(await use(page, { action: 'type', name: 'terminal', text: 'dir' })).toEqual({
    error: 'Nova AI never types into a terminal. To give Claude text, use send_to_claude; a paste into a terminal is nova_action term.paste.',
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['terminal text never appears in an outline', async (page, errors) => {
  await ready(page);
  await terms(page, 1);
  const mark = 'NOVA-SEE-SECRET-4417';
  await js(page, `hkOrder()[0].term.write('\\r\\n${mark}\\r\\n');true`);
  await expect
    .poll(() => js<boolean>(page, `(()=>{const b=hkOrder()[0].term.buffer.active;for(let i=0;i<b.length;i++)if(b.getLine(i)?.translateToString(true).includes('${mark}'))return true;return false})()`))
    .toBe(true);
  const wid = await js<string>(page, 'hkOrder()[0].wid');
  for (const where of [undefined, 'all', wid, 'windows']) {
    const o = await see(page, where);
    expect(o, String(where)).not.toContain(mark);
    expect(o, String(where)).toContain(`window ${wid} terminal`);
    // no ref ever points into a terminal
    expect(await js<boolean>(page, "[...NOVA_SEE.refs.values()].some(e=>!!e.closest('.xterm'))")).toBe(false);
  }
  expect(errors).toEqual([]);
}]);

test.describe('Nova AI sees and uses Nova (app)', { tag: ['@app', '@nova', '@dialogs', '@settings', '@sidebar'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe('Nova AI sees and uses Nova (demo)', { tag: ['@demo', '@nova', '@dialogs', '@settings', '@sidebar'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('the window git menu: a press opens it, its Push asks first, then pushes', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    const t = "tiles.find(t=>t.kind==='term'&&hkLive(t))";
    await expect.poll(() => js<boolean>(page, `!!${t}?.el.querySelector('.wg')&&${t}.el.querySelector('.wg').getClientRects().length>0`)).toBe(true);
    const wid = await js<string>(page, `${t}.wid`);
    expect(await use(page, { action: 'press', name: 'Git', where: wid })).toEqual({ ok: true });
    const o = await see(page);
    expect(o.split('\n')[0]).toMatch(/^menu ".*": \[b1 Pull\] \[b2 Push\] \[b3 Fetch\]/);
    const a = await use(page, { action: 'press', name: 'Push' });
    expect(a.needs_approval).toBe(true);
    // the menu is named by its title (project and branch), so the approval is for this window's menu only
    expect(a.phrase).toMatch(/^I approve pushing Push in the menu ".+ · .+"$/);
    expect(await js<boolean>(page, '!!menu')).toBe(true);
    await heard(page, 'I approve pushing');
    expect((await use(page, { action: 'press', name: 'Push' })).ok).toBe(true);
    await expect.poll(() => js<boolean>(page, '!menu')).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("a file's Run in its menu asks first, keyed on that file; approved, it runs", async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // the sidebar does not follow the new terminal (150 ms after it opens, follow would step the drawer from scripts to
    // nebula-app, so under load seed.js was gone by the right-click below); this test is about the menu, not follow
    await js(page, 'SET.follow=false;true');
    expect((await run(page, 'see_app', { folder: 'nebula-app/scripts' })).outline).toMatch(/\[b\d+ file seed\.js\]/);
    const terms = () => js<number>(page, 'tiles.length');
    const n = await terms();
    const a = await use(page, { action: 'menu', name: 'seed.js', item: ['Run seed.js'] });
    expect(a.needs_approval, JSON.stringify(a)).toBe(true);
    expect(a.phrase).toBe('I approve running Run seed.js in the menu "seed.js"');
    // nothing runs before the approval; the key holds the file's exact path, so it is never spent on another file
    expect(await terms()).toBe(n);
    expect(await js<string>(page, 'NAP.apr.key')).toBe('use_app|running|Run seed.js|the menu "seed.js"|~/Code/nebula-app/scripts/seed.js');
    await heard(page, 'I approve running');
    const ok = await use(page, { action: 'menu', name: 'seed.js', item: ['Run seed.js'] });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    await expect.poll(terms).toBe(n + 1);
    // the user's own click on the item runs at once, as ever
    await js(page, "(()=>{const r=[...document.querySelectorAll('#tree .row')].find(r=>r.dataset.path?.endsWith('/seed.js'));r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:200}));return true})()");
    await expect.poll(() => js<boolean>(page, "!!menu&&!!menu.querySelector('[data-mid=\"file.run\"]')")).toBe(true);
    // Nova AI's menu from the run above may still be on its way out: click in the one menu left
    await expect(page.locator('.menu.on')).toHaveCount(1);
    await page.locator('.menu.on [data-mid="file.run"]').click();
    await expect.poll(terms).toBe(n + 2);
    expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("a failed Ship step's Retry and Hand to Claude ask first, as pushes", async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // a failed pull step that offers Hand to Claude, on show in the Ship sheet
    await js(page, `(()=>{const top=shipList()[0],s=shipOf(top);s.steps=shipSteps(top);const i=s.steps.findIndex(k=>k.id==='pull');
      s.steps.forEach((k,j)=>{if(j<i)k.st='ok';});Object.assign(s.steps[i],{st:'fail',out:'CONFLICT in a.txt',hand:true});s.i=i;s.st='failed';
      SHIP_MODE.v='direct';openShip(top);return true})()`);
    await expect(page.locator('.ck-ship .ck-step.fail [data-sh="hand"]')).toBeAttached();
    for (const [sel, name] of [['hand', 'Hand to Claude'], ['retry', 'Retry']]) {
      const ask = await js<{ key: string; act: string } | null>(page, `seeAsk({el:SH.el.querySelector('.ck-step.fail [data-sh="${sel}"]'),name:${JSON.stringify(name)},ctx:'',g:{short:'ship'}})`);
      expect(ask, sel).not.toBeNull();
      expect(ask!.key).toBe(`use_app|pushing|${name}|ship`);
      expect(ask!.act).toBe(`pushing ${name} in ship`);
    }
    await js(page, 'closeShip(true);true');
    expect(preview.consoleErrors).toEqual([]);
  });
});
