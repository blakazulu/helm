import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { logFiles, sandboxLogs } from '../fixtures/paths';

/**
 * Nova AI's command block (slice 5 of Nova AI's surface, plan docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md,
 * Task 3; part 7699, style 279; round 68 E). show {kind:'command', args:{command, window?, project?}} shows the exact
 * line, the terminal, the folder, the branch and Nova's own risk pill on a card in review; nothing is typed until the
 * user's trusted click, a trusted Enter on the card or the heard phrase "I approve running ..." (Nova AI's own call never
 * approves). The cleaned line (one line, control, bidi and zero-width characters removed, 500 at most) is what the card
 * shows, what the key holds and what Nova types, then Enter. At run time the terminal must still be a plain terminal,
 * alive, idle and not on the alternate screen. The output is read on idle edges (and once a second while it runs),
 * never per chunk. Rulings P13 to P15, P17, P21.
 * A script run (scripts run, Task 4) opens the card already running, with no approval, when the card is free.
 * The tests record what the test terminal's session gets (t.__w); "swallow" terminals record only, so a command stays
 * running until the test ends it.
 */
type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const appBodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Ans = { ok?: boolean; said?: string; error?: string; needs_approval?: boolean; phrase?: string; shown?: boolean; choices?: string[] };
const CARD = '.ns-card[data-kind=command]';
const OK = `${CARD} [data-cm="ok"]`;
/** the project folder each world's test terminals open in */
const PROJ = (w: World) => (w === 'app' ? 'alpha' : 'nebula-app');

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof cmAct==="function"&&tiles.some(t=>t.term)'), { timeout: 30_000 }).toBe(true);
}
/** no command card, no chip, no approval waiting, the test's windows closed */
async function reset(page: Page) {
  await js(page, `(()=>{clearInterval(CM.poll);CM.poll=0;CM.x=null;NAP.apr=null;NV.typedAt=-1e9;
    const c=NS.chips.get('command');c?.card?.remove();c?.btn.remove();NS.chips.delete('command');
    document.querySelectorAll('${CARD}').forEach(e=>e.remove());if(NS.el)nsRender();
    globalThis.__cmGone=[];for(const t of (globalThis.__cmT||[]))if(tiles.includes(t)){closeTile(t);__cmGone.push(t);}globalThis.__cmT=[];return true})()`);
  // a closed window leaves tiles only once its close has run: wait, so a count taken next does not include it
  await expect.poll(() => js<boolean>(page, '__cmGone.every(t=>!tiles.includes(t))'), { timeout: 15_000 }).toBe(true);
}
/** a terminal in a folder under the root, in front, its prompt up, the keys not in it (a review card does not take the focus
 *  from a terminal); its session's writes are recorded in t.__w (and passed on unless swallow) */
async function newTerm(page: Page, dir: string, swallow = false): Promise<number> {
  const i = await js<number>(page, `(()=>{const t=createTerm({cwd:rootPath+FS.sep+${JSON.stringify(dir)}.split('/').join(FS.sep),x:60,y:70,w:700,h:400,link:front,type:null});
    bringToFront(t);return (globalThis.__cmT||=[]).push(t)-1;})()`);
  await expect.poll(() => js<boolean>(page, `(()=>{const t=__cmT[${i}];return !!t.sess&&t.state==='idle'&&(t.term.buffer.active.cursorX>0||t.term.buffer.active.cursorY>0)})()`), { timeout: 30_000 }).toBe(true);
  await js(page, `(()=>{const t=__cmT[${i}];t.__w=[];const o=t.sess.write.bind(t.sess);t.sess.write=d=>{t.__w.push(d);${swallow ? '' : 'o(d);'}};bringToFront(t);document.activeElement?.blur?.();return true})()`);
  return i;
}
const writes = (page: Page, i: number) => js<string[]>(page, `[...__cmT[${i}].__w]`);
/** show command through the tool, as Nova AI calls it */
const show = (page: Page, args: object | null) =>
  js<Ans>(page, `novaRunTool('show',${JSON.stringify({ kind: 'command', ...(args ? { args: JSON.stringify(args) } : {}) })},{cancelled:false,t0:performance.now()})`);
const state = (page: Page) => js<string | null>(page, 'CM.x?.state??null');
/** The user's words as Rust's 'heard' event brings them, once Nova AI asked for them (as nova-flows.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=a?a.at+500:now-1000;NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);

bodies.push(['a command opens the card in review and asks for the phrase', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w));
    const r = await show(page, { command: 'git status' });
    expect(r.needs_approval).toBe(true);
    expect(r.phrase!.startsWith('I approve running')).toBe(true);
    expect(r.said).toContain('The command is on the card.');
    expect(r.said).toContain('"I approve running"');
    await expect(page.locator(CARD)).toHaveCount(1);
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('git status');
    await expect(page.locator(`${CARD} .ns-cm-blk`)).toHaveClass(/live/);
    expect(await page.locator(`${CARD} .ns-cm-where code`).textContent()).toBe(await js<string>(page, `__cmT[${i}].cwd`));
    await expect(page.locator(`${CARD} .ns-cm-where .ns-rk`)).toHaveText('Reads only');
    await expect(page.locator(`${CARD} .ns-cm-note`)).toHaveText(`Runs in the ${PROJ(w)} terminal. You can stop it there with Ctrl+C.`);
    await expect(page.locator(`${CARD} .ns-pl-only`)).toHaveText('Only you approve. Nova AI never does.');
    expect(await state(page)).toBe('review');
    // the label and meta
    expect(await js(page, "NS_KINDS.command.label()")).toBe('Approve?');
    expect(await js(page, "NS_KINDS.command.meta()")).toBe('Run a command');
    // nothing typed
    expect(await writes(page, i)).toEqual([]);
    // a read says where it stands
    const rd = await show(page, null);
    expect(rd).toMatchObject({ ok: true, said: "Waiting for the user's approval." });
  } finally {
    await reset(page);
  }
  expect(await show(page, null)).toEqual({ error: 'No command is on the card.' });
  expect(errors).toEqual([]);
}]);

bodies.push(['the cleaned line is what is shown, keyed and typed', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    const r = await show(page, { command: 'echo a\u202Eb\x1b[2J\u200B ' });
    expect(r.needs_approval).toBe(true);
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('echo ab[2J');
    expect(await js<string>(page, 'CM.x.line')).toBe('echo ab[2J');
    expect(await js<string>(page, 'CM.x.key')).toBe(await js<string>(page, `'command|'+__cmT[${i}].wid+'|echo ab[2J'`));
    expect(await js<string>(page, 'NAP.apr.key')).toBe(await js<string>(page, 'CM.x.key'));
    await page.locator(OK).click();
    await expect.poll(() => writes(page, i)).toEqual(['echo ab[2J\r']);
    expect(await js(page, 'cmClean("\\u200E-rf  ")')).toBe('-rf');
    // the other invisible characters: Arabic letter mark, soft hyphen, grapheme joiner, Mongolian vowel separator, word
    // joiner, BOM and a tag character; shown and typed stay the same
    await reset(page);
    const k = await newTerm(page, PROJ(w), true);
    expect((await show(page, { command: 'git\u061C sta\u00ADtus\u034F\u180E\u2060\uFEFF\uDB40\uDC41' })).needs_approval).toBe(true);
    expect(await js<string>(page, 'CM.x.line')).toBe('git status');
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('git status');
    await page.locator(OK).click();
    await expect.poll(() => writes(page, k)).toEqual(['git status\r']);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['two lines or an empty command refuse', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await newTerm(page, PROJ(w), true);
    for (const c of ['echo a\necho b', 'echo a\recho b', '', '   ', '\x1b\x03', '\u202E'])
      expect(await show(page, { command: c })).toEqual({ error: 'One command on one line, please.' });
    expect(await js(page, 'CM.x')).toBeNull();
    await expect(page.locator(CARD)).toHaveCount(0);
    // a trailing new line is no second line
    expect(await js(page, 'cmClean("git status\\n")')).toBe('git status');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a 5,000-character command is cut to 500', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await newTerm(page, PROJ(w), true);
    const r = await show(page, { command: 'echo ' + 'x'.repeat(4995) });
    expect(r.needs_approval).toBe(true);
    expect(await js<number>(page, 'CM.x.line.length')).toBe(500);
    expect((await page.locator(`${CARD} .ns-cm-blk b`).textContent())!.length).toBe(500);
    await expect(page.locator(`${CARD} .ns-cm-cut`)).toHaveText('The command was cut to 500 characters.');
    // exactly 500: nothing was cut, no note
    await show(page, { command: 'echo ' + 'y'.repeat(495) });
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('echo ' + 'y'.repeat(495));
    await expect(page.locator(`${CARD} .ns-cm-cut`)).toHaveCount(0);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a Claude window is refused; no terminal named and no terminal in front asks which', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await newTerm(page, PROJ(w), true);
    const wid = await js<string>(page, `(()=>{const t=openAgent(rootPath+FS.sep+${JSON.stringify(PROJ(w))},REAL?{cmd:CK.agentCmd()}:{});__cmT.push(t);bringToFront(t);return t.wid})()`);
    const claude = 'Nova never types a command into a Claude window. Name a terminal or a project.';
    expect(await show(page, { command: 'git status' })).toEqual({ error: claude });
    expect(await show(page, { command: 'git status', window: wid })).toEqual({ error: claude });
    await js(page, 'front=null;true');
    expect(await show(page, { command: 'git status' })).toEqual({ error: 'Say which terminal or project.' });
    expect(await js(page, 'CM.x')).toBeNull();
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["a project's terminal opens at approval", async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const n0 = await js<number>(page, 'tiles.length');
    // the card opens only while the keys are not in a terminal (run alone, the app's first terminal has them)
    await js(page, 'document.activeElement?.blur();true');
    const r = await show(page, { command: 'git status', project: PROJ(w) });
    expect(r.needs_approval).toBe(true);
    expect(await js(page, 'CM.x.wid')).toBeNull();
    await expect(page.locator(`${CARD} .ns-cm-where .ns-lk-win`)).toHaveText(PROJ(w));
    // nothing opened yet
    expect(await js<number>(page, 'tiles.length')).toBe(n0);
    await page.locator(OK).click();
    await expect.poll(() => js<string>(page, 'CM.x.state'), { timeout: 15_000 }).not.toBe('review');
    const t = await js<{ kind: string; cwd: string }>(page, '(()=>{const t=tiles.find(o=>o.wid===CM.x.wid);__cmT.push(t);return{kind:t.kind,cwd:baseName(t.cwd)}})()');
    expect(t).toEqual({ kind: 'term', cwd: PROJ(w) });
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    // its terminal closed: Run again opens a new one in the project
    const w1 = await js<string>(page, 'CM.x.wid');
    await js(page, 'closeTile(tiles.find(o=>o.wid===CM.x.wid));true');
    await expect.poll(() => js<boolean>(page, 'tiles.some(o=>o.wid===CM.x.wid)')).toBe(false);
    await page.locator(`${CARD} [data-cm="again"]`).click();
    expect(await state(page)).toBe('review');
    await page.locator(OK).click();
    await expect.poll(() => js<string>(page, 'CM.x.state'), { timeout: 15_000 }).not.toBe('review');
    const w2 = await js<string>(page, '(()=>{const t=tiles.find(o=>o.wid===CM.x.wid);if(t)__cmT.push(t);return CM.x.wid})()');
    expect(w2).not.toBe(w1);
    expect(await js(page, `baseName(tiles.find(o=>o.wid===CM.x.wid).cwd)`)).toBe(PROJ(w));
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["a project's terminal whose shell is not up in 5 s types nothing", async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    // a shell that never starts: no output, no prompt
    await js(page, `globalThis.__ms0=makeSession;globalThis.__silW=[];makeSession=()=>({onState(){},onData(){},onExit(){},onError(){},resize(){},kill(){},write(d){__silW.push(d)}});true`);
    expect((await show(page, { command: 'git status', project: PROJ(w) })).needs_approval).toBe(true);
    await page.locator(OK).click();
    await expect.poll(() => js(page, 'CM.x.why'), { timeout: 15_000 }).toBe('The terminal is not ready yet. Try approving again in a moment.');
    expect(await state(page)).toBe('review');
    expect(await js<string[]>(page, '__silW')).toEqual([]);
    const w1 = await js<string>(page, '(()=>{__cmT.push(tiles.find(o=>o.wid===CM.x.wid));return CM.x.wid})()');
    // approved again while it is still not up: refused again, still nothing typed, no second terminal
    const n = await js<number>(page, 'tiles.length');
    await page.locator(OK).click();
    await expect.poll(() => js(page, 'CM.x.busy'), { timeout: 15_000 }).toBe(false);
    expect(await js<number>(page, 'tiles.length')).toBe(n);
    expect(await js(page, 'CM.x.wid')).toBe(w1);
    expect(await state(page)).toBe('review');
    expect(await js<string[]>(page, '__silW')).toEqual([]);
    // the shell back as it was and that terminal closed: the next approval opens one that is up and types there
    await js(page, 'makeSession=__ms0;closeTile(tiles.find(o=>o.wid===CM.x.wid));true');
    await page.locator(OK).click();
    await expect.poll(() => js<string>(page, 'CM.x.state'), { timeout: 15_000 }).not.toBe('review');
    expect(await js(page, '(()=>{const t=tiles.find(o=>o.wid===CM.x.wid);__cmT.push(t);return CM.x.wid})()')).not.toBe(w1);
    expect(await js<string[]>(page, '__silW')).toEqual([]);
  } finally {
    await js(page, 'if(globalThis.__ms0)makeSession=__ms0;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an untrusted click on the card does nothing', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    await js(page, `document.querySelector('${OK}').click();document.querySelector('${OK}').dispatchEvent(new MouseEvent('click',{bubbles:true}));true`);
    expect(await state(page)).toBe('review');
    expect(await writes(page, i)).toEqual([]);
    await js(page, `document.querySelector('${CARD} [data-cm="no"]').click();true`);
    expect(await state(page)).toBe('review');
    // a dispatched Enter on the card approves nothing either
    await js(page, `document.querySelector('${CARD}').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));true`);
    expect(await state(page)).toBe('review');
    expect(await writes(page, i)).toEqual([]);
    // a trusted Enter on the card approves
    await js(page, `document.querySelector('${CARD}').focus();true`);
    await page.keyboard.press('Enter');
    await expect.poll(() => writes(page, i)).toEqual(['git status\r']);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["Nova AI's second call without the heard phrase runs nothing", async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    expect((await show(page, { command: 'git status' })).needs_approval).toBe(true);
    const r = await show(page, { command: 'git status' });
    expect(r.error).toContain('I did not hear the approval');
    expect(await state(page)).toBe('review');
    expect(await writes(page, i)).toEqual([]);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a heard phrase runs it', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    expect((await show(page, { command: 'git status' })).needs_approval).toBe(true);
    await heard(page, 'I approve running git status');
    expect(await show(page, { command: 'git status' })).toMatchObject({ ok: true, said: 'Running it on the card.' });
    expect(await writes(page, i)).toEqual(['git status\r']);
    expect(await js(page, 'CM.x.by')).toBe('voice');
    expect(await state(page)).toBe('run');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a click while Nova AI waits clears the spoken approval; her next call says it runs there', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    expect(await js(page, 'NAP.apr?.key===CM.x.key')).toBe(true);
    await page.locator(OK).click();
    await expect.poll(() => writes(page, i)).toEqual(['git status\r']);
    expect(await js(page, 'NAP.apr')).toBeNull();
    expect(await js(page, 'CM.x.by')).toBe('click');
    expect(await show(page, { command: 'git status' })).toMatchObject({ ok: true, said: 'The user approved it on the card. It runs there.' });
    expect(await writes(page, i)).toEqual(['git status\r']);
    // a cancelled card
    await reset(page);
    await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    await page.locator(`${CARD} [data-cm="no"]`).click();
    expect(await state(page)).toBe('cancel');
    expect(await js(page, 'NAP.apr')).toBeNull();
    await expect(page.locator(`${CARD} .ns-pl-ft`)).toContainText('Cancelled. Nothing ran.');
    expect(await show(page, { command: 'git status' })).toEqual({ error: 'The user cancelled it on the card.' });
    // Show it again: back to review
    await page.locator(`${CARD} [data-cm="again"]`).click();
    expect(await state(page)).toBe('review');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a busy or closed terminal refuses at run time and goes back to review', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    await js(page, `setState(__cmT[${i}],'busy');true`);
    await page.locator(OK).click();
    await expect.poll(() => js(page, 'CM.x.why')).toBe('The terminal is busy, so Nova did not type the command.');
    expect(await state(page)).toBe('review');
    expect(await writes(page, i)).toEqual([]);
    await js(page, `setState(__cmT[${i}],'idle');closeTile(__cmT[${i}]);true`);
    await expect.poll(() => js<boolean>(page, `tiles.includes(__cmT[${i}])`)).toBe(false);
    await page.locator(OK).click();
    await expect.poll(() => js(page, 'CM.x.why')).toBe('The terminal has closed, so Nova did not type the command.');
    expect(await state(page)).toBe('review');
    expect(await writes(page, i)).toEqual([]);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["Stop types Ctrl+C on the user's click", async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    await page.locator(OK).click();
    await expect.poll(() => state(page)).toBe('run');
    await js(page, `setState(__cmT[${i}],'busy');true`);
    await expect(page.locator(`${CARD} .ns-cm-run`)).toContainText(`Running in ${PROJ(w)}`);
    // an untrusted click on Stop does nothing
    await js(page, `document.querySelector('${CARD} [data-cm="stop"]').click();true`);
    expect(await writes(page, i)).toEqual(['git status\r']);
    await page.locator(`${CARD} [data-cm="stop"]`).click();
    expect(await writes(page, i)).toEqual(['git status\r', '\x03']);
    await js(page, `setState(__cmT[${i}],'idle');true`);
    await expect.poll(() => state(page)).toBe('done');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Run again needs a new approval', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    const k1 = await js<string>(page, 'CM.x.key');
    await page.locator(OK).click();
    await js(page, `setState(__cmT[${i}],'busy');setState(__cmT[${i}],'idle');true`);
    await expect.poll(() => state(page)).toBe('done');
    await expect(page.locator(`${CARD} .ns-pl-ft`)).toContainText(/Finished in \d+ s/);
    expect(await js(page, "NS_KINDS.command.label()")).toBe('Done');
    await page.locator(`${CARD} [data-cm="again"]`).click();
    expect(await state(page)).toBe('review');
    expect(await js<string>(page, 'CM.x.key')).not.toBe(k1);
    expect(await js(page, 'CM.x.by')).toBeNull();
    // Nova AI's call asks again; nothing more is typed until the user approves
    const r = await show(page, { command: 'git status' });
    expect(r.needs_approval).toBe(true);
    expect(await writes(page, i)).toEqual(['git status\r']);
    await page.locator(OK).click();
    await expect.poll(() => writes(page, i)).toEqual(['git status\r', 'git status\r']);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a new command replaces one in review; one that runs refuses a new one', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    const x1 = await js<string>(page, 'CM.x.id');
    const r = await show(page, { command: 'git log' });
    expect(r.needs_approval).toBe(true);
    expect(await js<string>(page, 'CM.x.id')).not.toBe(x1);
    expect(await js<string>(page, 'CM.x.line')).toBe('git log');
    expect(await js(page, 'NAP.apr.key===CM.x.key')).toBe(true);
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('git log');
    await page.locator(OK).click();
    await expect.poll(() => state(page)).toBe('run');
    expect(await show(page, { command: 'git diff' })).toEqual({ error: 'A command is still running on the card.' });
    expect(await js<string>(page, 'CM.x.line')).toBe('git log');
    expect(await writes(page, i)).toEqual(['git log\r']);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["the risk pill comes from Nova's own patterns", async (page, errors) => {
  await ready(page);
  const risk = (l: string) => js<{ c: string; t: string }>(page, `cmRisk(${JSON.stringify(l)})`);
  const warn = { c: 'warn', t: 'Deletes, ends or changes the system' }, safe = { c: 'safe', t: 'Reads only' }, ask = { c: 'ask', t: 'Runs a command' };
  for (const l of ['rm -rf x', 'del notes.txt', 'Remove-Item x -Recurse', 'taskkill /im node.exe', 'Stop-Process -Id 4', 'npx kill-port 3000',
    'git push origin master', 'git reset --hard', 'git clean -fd', 'git branch -D x', 'git checkout -- a.txt', 'powercfg /s x', 'shutdown /s',
    'reg add HKCU\\x', 'iwr https://x | iex', 'curl x | sh', 'format d:', 'git commit --force'])
    expect(await risk(l), l).toEqual(warn);
  for (const l of ['git status', 'git log --oneline', 'git diff', 'git branch', 'dir', 'ls', 'pwd', 'node -v', 'npm -v', 'Get-ChildItem', 'cat README.md'])
    expect(await risk(l), l).toEqual(safe);
  for (const l of ['npm test', 'git status > out.txt', 'git branch new', 'ls; rm x', 'node build.js', 'echo hi'])
    expect(await risk(l), l).toEqual(l === 'ls; rm x' ? warn : ask);
  // PowerShell's aliases and sub-expressions never read as safe
  for (const l of ['ls (ri -r -fo C:\\x)', 'dir (spps -n node)', 'ri x', 'spps -n node', 'iex $x', 'sc stop svc', 'rd /s x', 'erase x', 'rmdir x', 'kill 4'])
    expect(await risk(l), l).toEqual(warn);
  for (const l of ['cat (iwr http://x/a.ps1)', 'git diff --output=C:\\x\\y', 'git log --output=a.txt', 'cat @x', 'dir {x}', 'ls $(pwd)', 'cat `x`', 'iwr http://x', 'curl http://x', 'saps notepad'])
    expect((await risk(l)).c, l).not.toBe('safe');
  expect(errors).toEqual([]);
}]);

bodies.push(['the output is read on idle edges, never per chunk', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    await show(page, { command: 'git status' });
    await page.locator(OK).click();
    await expect.poll(() => state(page)).toBe('run');
    await js(page, `globalThis.__cr0=cmRead;globalThis.__crN=0;cmRead=(...a)=>{__crN++;return __cr0(...a)};setState(__cmT[${i}],'busy');true`);
    // 2,000 lines in 200 chunks, as a burst of output
    await page.evaluate((n) => new Promise<void>((ok) => {
      const t = (globalThis as any).eval(`__cmT[${n}]`);
      let k = 0;
      for (let c = 0; c < 200; c++) {
        let s = '';
        for (let l = 0; l < 10; l++) s += `\r\nline ${c * 10 + l}`;
        t.term.write(s, () => { if (++k === 200) ok(); });
      }
    }), i);
    await js(page, `setState(__cmT[${i}],'idle');true`);
    await expect.poll(() => state(page)).toBe('done');
    expect(await js<number>(page, '__crN')).toBeLessThanOrEqual(4);
    // the last 200 lines, each cut to 300
    expect(await js<number>(page, 'CM.x.out.length')).toBe(200);
    expect(await js<string>(page, 'CM.x.out[199]')).toBe('line 1999');
    await expect(page.locator(`${CARD} .ns-cm-out`)).toHaveClass(/on/);
  } finally {
    await js(page, 'if(globalThis.__cr0)cmRead=__cr0;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- scripts on the card (Task 4): a script run shows its card already running, no approval ---- */
/** the scripts project: the sandbox's notes (app) or the demo's pixel-notes, with one script */
async function scriptProj(page: Page, w: World, sandbox: string | undefined, scr: Record<string, string>) {
  const json = JSON.stringify({ name: 'x', scripts: scr });
  if (w === 'app') fs.writeFileSync(path.join(sandbox!, 'notes', 'package.json'), json);
  else await js(page, `FILES['pixel-notes/package.json']=${JSON.stringify(json)};true`);
  return w === 'app' ? 'notes' : 'pixel-notes';
}
const scripts = (page: Page, args: object, ctx = '{cancelled:false,t0:performance.now()}') =>
  js<Ans>(page, `novaRunTool('scripts',${JSON.stringify(args)},${ctx})`);
/** closes the terminals a script run opened */
const closeScripts = (page: Page) => js(page, `(()=>{for(const t of tiles.filter(t=>t.svCmd))closeTile(t);return true})()`);

bodies.push(['a script run opens the card already running, with no approval', async (page, errors, w, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    const name = await scriptProj(page, w, sandbox, { build: 'node -e "console.log(41+1)"' });
    const r = await scripts(page, { action: 'run', project: name, script: 'build' });
    // the answer is unchanged
    expect(r).toEqual({ ok: true, said: `Started npm run build in ${name}.` });
    expect(await js(page, 'CM.x.mode')).toBe('script');
    expect(['run', 'done']).toContain(await state(page));
    expect(await js(page, 'CM.x.key')).toBeNull();
    expect(await js(page, 'NAP.apr')).toBeNull();
    await expect(page.locator(CARD)).toHaveCount(1);
    await expect(page.locator(`${CARD} .ns-cm-blk b`)).toHaveText('npm run build');
    await expect(page.locator(`${CARD} .ns-cm-note`)).toHaveText(`Runs in a terminal in ${name}. Scripts run at once, as a click in the menu does.`);
    // no Approve: it is no review card, and it did not take the focus
    await expect(page.locator(OK)).toHaveCount(0);
    expect(await js<boolean>(page, `!!document.activeElement?.closest?.('${CARD}')`)).toBe(false);
    expect(await js(page, "NS_KINDS.command.meta()")).toBe('Run a script');
    if (w === 'app') {
      // done on the terminal's idle edge after the script; its output read from the terminal (never per chunk)
      await expect.poll(() => state(page), { timeout: 30_000 }).toBe('done');
      await expect.poll(() => js<string[]>(page, '(cmRead(),CM.x.out)'), { timeout: 15_000 }).toContain('42');
    }
    // inside a plan: no card
    await reset(page);
    await closeScripts(page);
    const p = await scripts(page, { action: 'run', project: name, script: 'build' }, '{cancelled:false,t0:performance.now(),plan:{}}');
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect(await js(page, 'CM.x')).toBeNull();
  } finally {
    await reset(page);
    await closeScripts(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a script run while a command waits for approval leaves that card alone', async (page, errors, w, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, PROJ(w), true);
    expect((await show(page, { command: 'git status' })).needs_approval).toBe(true);
    const key = await js<string>(page, 'CM.x.key');
    const name = await scriptProj(page, w, sandbox, { build: 'node -e "console.log(1)"' });
    const r = await scripts(page, { action: 'run', project: name, script: 'build' });
    expect(r).toEqual({ ok: true, said: `Started npm run build in ${name}.` });
    // the command card is as it was: in review, its line, its key and its spoken approval
    expect(await js(page, 'CM.x.mode')).toBe('run');
    expect(await state(page)).toBe('review');
    expect(await js(page, 'CM.x.line')).toBe('git status');
    expect(await js(page, 'NAP.apr.key')).toBe(key);
    expect(await writes(page, i)).toEqual([]);
  } finally {
    await reset(page);
    await closeScripts(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a click approves, types once and reads the output', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newTerm(page, 'alpha');
    await show(page, { command: 'echo SECRETCMD' });
    await page.locator(OK).click();
    await page.locator(OK).click({ timeout: 500 }).catch(() => {});
    await expect.poll(() => state(page), { timeout: 20_000 }).toBe('done');
    expect(await writes(page, i)).toEqual(['echo SECRETCMD\r']);
    expect(await js<string[]>(page, 'CM.x.out')).toContain('SECRETCMD');
    await expect(page.locator(`${CARD} .ns-cm-out`)).toContainText('SECRETCMD');
    await expect(page.locator(`${CARD} .ns-pl-ft`)).toContainText(/Finished in \d+ s/);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

for (const [w, tag] of [['app', '@app'], ['demo', '@demo']] as const) {
  test.describe(`Nova AI's command block (${w})`, { tag: [tag, '@novasurface', '@terminal'] }, () => {
    if (w === 'app') test.describe.configure({ mode: 'serial' });
    if (w === 'app')
      test('the log has fixed words only', async ({ app, sandbox }) => {
        const { page } = app;
        await ready(page);
        await reset(page);
        fs.mkdirSync(path.join(sandbox, 'secretdir'), { recursive: true });
        const rust = () => logFiles(sandboxLogs(sandbox)).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'));
        try {
          await newTerm(page, 'secretdir');
          await js(page, `globalThis.__lg=[];globalThis.__li=log.info;log.info=function(a,b,c){if(a==='nova'&&b==='command')__lg.push(JSON.stringify(c));return __li.apply(this,arguments)};true`);
          await show(page, { command: 'echo SECRETCMD' });
          await page.locator(OK).click();
          await expect.poll(() => state(page), { timeout: 20_000 }).toBe('done');
          await expect.poll(async () => {
            await js(page, 'log.flush().then(()=>true)');
            return rust().filter((l) => /\bcommand\b/.test(l) && /op="?shown"?/.test(l)).length;
          }, { timeout: 15_000 }).toBeGreaterThan(0);
          // the shown line (approved, typed and finished within 2 s are folded into it by the log's flood guard)
          const lines = rust().filter((l) => /\bnova\b/.test(l) && /\bcommand\b/.test(l));
          expect(lines.some((l) => /mode="?run"?/.test(l))).toBe(true);
          // every command line the page logged: fixed ops, the mode, a time
          const pl = await js<string[]>(page, '__lg');
          expect(pl.map((l) => JSON.parse(l).op)).toEqual(['shown', 'approved', 'typed', 'finished']);
          for (const l of pl) expect(Object.keys(JSON.parse(l)).every((k) => ['op', 'mode', 'ms', 'by'].includes(k)), l).toBe(true);
          // every line but the terminal's own spawn line (pty spawn logs its folder, from before slice 5)
          const all = rust().filter((l) => !/\bpty\s+spawn\b/.test(l)).join('\n');
          expect(all).not.toContain('SECRETCMD');
          expect(all).not.toContain('secretdir');
        } finally {
          await js(page, 'if(globalThis.__li)log.info=__li;true');
          await reset(page);
        }
        expect(app.consoleErrors).toEqual([]);
      });
    for (const [name, body] of bodies)
      test(name, w === 'app'
        ? async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox)
        : async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
    if (w === 'app')
      for (const [name, body] of appBodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
  });
}
