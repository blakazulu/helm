import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { logFiles, sandboxLogs } from '../fixtures/paths';

/**
 * Nova AI's What Claude did card (slice 4 of Nova AI's surface, plan docs/superpowers/plans/2026-12-11-nova-surface-slice-4.md,
 * Task 7; part 7696, style 276; round 68 C). show {kind:'claude'} with no summary reads the last turn of a Claude
 * window's session (Rust claude_last_turn: the prompt, Claude's words, tool counts, edited paths, test counts) and
 * answers it wrapped untrusted, never the paths or a diff; the card lists the files the turn named inside the project
 * with git's counts (one git diff --numstat), and a chip opens its diff (git diff HEAD -- <rel>, read on the page only).
 * A second call with summary fills Nova AI's words. In the demo a real call answers only in the app.
 * The app's Claude home is the sandbox's .claude folder (NOVA_E2E_CLAUDE_HOME unset).
 */
type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], sandbox: string) => Promise<void>;
const appBodies: [string, Body][] = [];
const demoBodies: [string, (page: Page, errors: string[]) => Promise<void>][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Ans = { ok?: boolean; said?: string; error?: string; plan?: string };
const CARD = '.ns-card[data-kind=claude]';
const SID = '1b2c3d4e-0000-4000-8000-00000000c1a5';
const FROM = '2026-12-11T08:23:00.000Z',
  TO = '2026-12-11T08:29:00.000Z';

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof cdAct==="function"&&tiles.some(t=>t.term)'), { timeout: 30_000 }).toBe(true);
}
/** No turn kept, no chip or card, the test's windows closed. */
async function reset(page: Page) {
  await js(page, `(()=>{CD.x=null;CD.open=null;const c=NS.chips.get('claude');c?.card?.remove();c?.btn.remove();NS.chips.delete('claude');
    document.querySelectorAll('${CARD}').forEach(e=>e.remove());if(NS.el)nsRender();
    for(const t of (globalThis.__cdT||[]))if(tiles.includes(t))closeTile(t);globalThis.__cdT=[];return true})()`);
}
/** a silenced window: nothing it would type reaches a shell, its own output is dropped */
const OWN = "t=>{t.sess.write=()=>{};t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};return t;}";
/** a Claude window in a folder under the root, in front, holding session sid */
async function newClaude(page: Page, dir: string, sid: string | null): Promise<number> {
  return js<number>(page, `(()=>{const t=(${OWN})(openAgent(rootPath+FS.sep+${JSON.stringify(dir)},{cmd:CK.agentCmd(),w:900,h:420}));
    t.sid=${JSON.stringify(sid)}||undefined;bringToFront(t);return (globalThis.__cdT||=[]).push(t)-1;})()`);
}
async function newTerm(page: Page, dir: string): Promise<number> {
  return js<number>(page, `(()=>{const t=(${OWN})(createTerm({cwd:rootPath+FS.sep+${JSON.stringify(dir)},x:60,y:70,w:700,h:400,link:front,type:null}));bringToFront(t);return (globalThis.__cdT||=[]).push(t)-1;})()`);
}
/** show claude through the tool, as Nova AI calls it */
const show = (page: Page, args: object | null, open = true, ctx: object = { cancelled: false }) =>
  js<Ans>(page, `novaRunTool('show',${JSON.stringify({ kind: 'claude', ...(args ? { args: JSON.stringify(args) } : {}), ...(open ? { open: true } : {}) })},${JSON.stringify(ctx)})`);

/** The session file: a typed prompt, Claude's words, an Edit of src/app.js, an Edit of src/gone.js (no such file),
 * a Write outside the project (beta), and a Bash run whose result has the test summary. Tool inputs and results carry
 * SECRET words that must never reach the answer or the log. */
function writeTurn(sandbox: string) {
  const alpha = path.join(sandbox, 'alpha');
  const line = (o: object) => JSON.stringify(o);
  const rows = [
    line({ type: 'user', timestamp: '2026-12-11T08:00:00.000Z', cwd: alpha, message: { role: 'user', content: 'an older prompt' } }),
    line({ type: 'assistant', timestamp: '2026-12-11T08:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'An older answer.' }] } }),
    line({ type: 'user', timestamp: FROM, cwd: alpha, message: { role: 'user', content: 'SECRETPROMPT fix the app' } }),
    line({ type: 'assistant', timestamp: '2026-12-11T08:24:00.000Z', message: { role: 'assistant', content: [
      { type: 'text', text: 'SECRETSAID I fixed the start line.' },
      { type: 'tool_use', id: 'tu1', name: 'Edit', input: { file_path: path.join(alpha, 'src', 'app.js'), old_string: 'SECRETOLD', new_string: 'SECRETNEW' } }] } }),
    line({ type: 'user', timestamp: '2026-12-11T08:25:00.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'SECRETRESULT ok' }] } }),
    line({ type: 'assistant', timestamp: '2026-12-11T08:26:00.000Z', message: { role: 'assistant', content: [
      { type: 'tool_use', id: 'tu2', name: 'Edit', input: { file_path: path.join(alpha, 'src', 'gone.js'), old_string: 'a', new_string: 'b' } },
      { type: 'tool_use', id: 'tu3', name: 'Write', input: { file_path: path.join(sandbox, 'beta', 'index.html'), content: 'SECRETWRITE' } },
      { type: 'tool_use', id: 'tu4', name: 'Bash', input: { command: 'npm test' } }] } }),
    line({ type: 'user', timestamp: '2026-12-11T08:28:00.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu4', content: ' Tests  1 failed | 12 passed (13)' }] } }),
    line({ type: 'assistant', timestamp: TO, message: { role: 'assistant', content: [{ type: 'text', text: 'One test still fails.' }] } }),
  ];
  const dir = path.join(sandbox, '.claude', 'projects', 'p');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${SID}.jsonl`), rows.join('\n') + '\n');
  // the project file the turn changed: one line replaced by two (+2 -1)
  fs.writeFileSync(path.join(alpha, 'src', 'app.js'), "console.log('alpha changed');\nconsole.log('two');\n");
}
function dropTurn(sandbox: string) {
  fs.rmSync(path.join(sandbox, '.claude', 'projects', 'p'), { recursive: true, force: true });
  fs.writeFileSync(path.join(sandbox, 'alpha', 'src', 'app.js'), "console.log('alpha');\n");
}
/** a read of the fixture's turn in a Claude window in alpha */
async function readTurn(page: Page, sandbox: string): Promise<number> {
  writeTurn(sandbox);
  const c = await newClaude(page, 'alpha', SID);
  const r = await show(page, null);
  expect(r.error).toBeUndefined();
  expect(r.ok).toBe(true);
  await expect(page.locator(`${CARD} .ns-cd-f`)).toHaveCount(2);
  return c;
}

appBodies.push(['a read sends the turn wrapped and opens the card with files and tests', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    writeTurn(sandbox);
    await newClaude(page, 'alpha', SID);
    const r = await show(page, null);
    expect(r.ok).toBe(true);
    const note = await js<string>(page, 'NOVA_UNTRUSTED_NOTE');
    expect(r.said).toBe(`Read the last turn of Claude in alpha. ${note} Now call show claude again with summary.`);
    const plan = r.plan!;
    expect(plan.startsWith('<untrusted what="transcript">')).toBe(true);
    expect(plan).toContain('You asked: SECRETPROMPT fix the app');
    expect(plan).toContain('Claude said: SECRETSAID I fixed the start line.\nOne test still fails.');
    expect(plan).toContain('Tools: Bash 1, Edit 2, Write 1');
    expect(plan).toContain('Tests: 12 passed, 1 failed');
    // never a path, a file name, a tool input or result, or a diff
    for (const no of ['app.js', 'gone.js', 'index.html', sandbox, 'SECRETNEW', 'SECRETOLD', 'SECRETRESULT', 'SECRETWRITE', 'console.log', 'an older prompt'])
      expect(plan).not.toContain(no);
    // the card: the source row, Nova AI reading, the test bar, the files inside the project only
    await expect(page.locator(`${CARD} .ns-lk-win`)).toHaveText('Claude in alpha');
    const hm = await js<string[]>(page, `[timeHm(Date.parse(${JSON.stringify(FROM)})),timeHm(Date.parse(${JSON.stringify(TO)}))]`);
    await expect(page.locator(`${CARD} .ns-lk-src code`)).toHaveText(`last turn, ${hm[0]} to ${hm[1]}`);
    await expect(page.locator(`${CARD} .ns-lk-nv p`)).toHaveText('Nova AI is reading the turn.');
    await expect(page.locator(`${CARD} .ns-cd-t`)).toHaveText('12 passed · 1 failed');
    await expect(page.locator(`${CARD} .ns-cd-tb i`)).toHaveCount(2);
    await expect(page.locator(`${CARD} .ns-cd-h span`)).toHaveText('2 files, +2 -1');
    const chips = page.locator(`${CARD} .ns-cd-f`);
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toHaveText('app.js+2-1');
    await expect(chips.nth(0)).toHaveAttribute('aria-expanded', 'false');
    // the chip's accessible name is fixed: never a file name
    expect(await chips.nth(0).getAttribute('aria-label')).not.toContain('app.js');
    await expect(page.locator(`${CARD} .ns-lk-priv`)).toHaveText('From the transcript, read on request');
    await expect(page.locator(`${CARD} [data-cd=jump]`)).toHaveText('Jump to alpha');
    // the chip and its tip
    expect(await js<string>(page, "NS_KINDS.claude.tip()")).toBe('What Claude did in alpha: 2 files');
    expect(await js<string>(page, "NS_KINDS.claude.meta()")).toBe('alpha · last turn');
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(["a fill shows Nova AI's summary; a fill before a read refuses", async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    expect((await show(page, { summary: 'Too soon.' })).error).toBe('Read it first: call show claude with no summary.');
    await readTurn(page, sandbox);
    const r = await show(page, { summary: 'Claude fixed the start line. One test still fails.' });
    expect(r).toEqual({ ok: true, said: 'On the card.' });
    await expect(page.locator(`${CARD} .ns-lk-nv p`)).toHaveText('Claude fixed the start line. One test still fails.');
    await expect(page.locator(`${CARD} .ns-lk-nv`)).not.toHaveClass(/\bwait\b/);
    // cut to 500 characters
    await show(page, { summary: 'x'.repeat(900) });
    expect(await js<number>(page, '[...CD.x.summary].length')).toBe(500);
    // a read of another talk is not this talk's
    await js(page, "CD.x.sess='another talk';true");
    expect((await show(page, { summary: 'Stale.' })).error).toBe('Read it first: call show claude with no summary.');
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a chip opens its diff from git and nothing of it reaches Gemini', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, 'globalThis.__gr=[];globalThis.__gr0=desktop.nova.gitRun;desktop.nova.gitRun=(top,args,ms)=>{__gr.push(args);return __gr0(top,args,ms)};true');
  try {
    writeTurn(sandbox);
    await newClaude(page, 'alpha', SID);
    const r = await show(page, null);
    expect(r.ok).toBe(true);
    await expect(page.locator(`${CARD} .ns-cd-f`)).toHaveCount(2);
    // one numstat for the turn's files inside the project
    expect(await js<string[][]>(page, '__gr')).toEqual([['-c', 'core.quotepath=false', 'diff', '--numstat', 'HEAD', '--', ':(literal)src/app.js', ':(literal)src/gone.js']]);
    const chip = page.locator(`${CARD} .ns-cd-f`).nth(0);
    await chip.click();
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`${CARD} .ns-cd-x`)).toHaveClass(/\bon\b/);
    await expect(page.locator(`${CARD} .ns-cd-p`)).toHaveText('src/app.js');
    await expect(page.locator(`${CARD} .ns-cd-x .ns-diff span.p`)).toHaveText(["+console.log('alpha changed');", "+console.log('two');"]);
    await expect(page.locator(`${CARD} .ns-cd-x .ns-diff span.m`)).toHaveText(["-console.log('alpha');"]);
    expect(await js<string[][]>(page, '__gr.slice(1)')).toEqual([['-c', 'core.quotepath=false', 'diff', 'HEAD', '--', ':(literal)src/app.js']]);
    // closed and opened again: the diff is kept, git is not asked again
    await chip.click();
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`${CARD} .ns-cd-x`)).not.toHaveClass(/\bon\b/);
    await chip.click();
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    expect(await js<number>(page, '__gr.length')).toBe(2);
    // nothing of it reaches Gemini: the fill's answer is fixed words, the read's plan had no diff (above)
    expect(await show(page, { summary: 'Done.' })).toEqual({ ok: true, said: 'On the card.' });
    expect(JSON.stringify(r)).not.toContain('alpha changed');
  } finally {
    await js(page, 'desktop.nova.gitRun=__gr0;true');
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a file the turn named but git no longer shows reads no change now', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    await readTurn(page, sandbox);
    await expect(page.locator(`${CARD} .ns-cd-f`).nth(1)).toHaveText('gone.jsno change now');
    await expect(page.locator(`${CARD} .ns-cd-f`).nth(1)).toHaveClass(/\bnone\b/);
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a Claude window with no session says so; a terminal is not a Claude window', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    await newClaude(page, 'alpha', null);
    expect((await show(page, null)).error).toBe('Claude in alpha has no turn Nova can read yet.');
    // a session with no file
    await js(page, `__cdT[0].sid='${SID.replace('c1a5', 'ffff')}';true`);
    expect((await show(page, null)).error).toBe('Nova found no finished turn for Claude in alpha.');
    expect(await js<boolean>(page, 'CD.x===null')).toBe(true);
    const i = await newTerm(page, 'alpha');
    const wid = await js<string>(page, `__cdT[${i}].wid`);
    expect((await show(page, { window: wid })).error).toBe('the alpha window is not a Claude window.');
    await expect(page.locator(CARD)).toHaveCount(0);
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['Jump brings the window forward; a closed window says so', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    const c = await readTurn(page, sandbox);
    await newTerm(page, 'beta');
    expect(await js<boolean>(page, `front===__cdT[${c}]`)).toBe(false);
    await page.locator(`${CARD} [data-cd=jump]`).click();
    await expect.poll(() => js<boolean>(page, `front===__cdT[${c}]`)).toBe(true);
    await js(page, `closeTile(__cdT[${c}]);true`);
    await expect.poll(() => js<boolean>(page, `tiles.includes(__cdT[${c}])`)).toBe(false);
    await page.locator(`${CARD} [data-cd=jump]`).click();
    await expect.poll(() => js<string>(page, "document.querySelector('#toast')?.textContent||''")).toBe('That window is closed.');
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['Copy copies the summary and the files', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, "window.__cb=[];window.__cbReal=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{__cb.push(t)}}});true");
  try {
    await readTurn(page, sandbox);
    await show(page, { summary: 'Claude fixed the start line.' });
    await page.locator(`${CARD} [data-cd=copy]`).click();
    await expect.poll(() => js<string[]>(page, '__cb')).toEqual(['Claude fixed the start line.\nsrc/app.js +2 -1\nsrc/gone.js no change now']);
    await expect(page.locator(`${CARD} [data-cd=copy]`)).toHaveText('Copied');
  } finally {
    await js(page, "Object.defineProperty(navigator,'clipboard',{configurable:true,value:window.__cbReal});true");
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

/** another session: a typed prompt and Edits of the given paths (absolute) */
function writeSession(sandbox: string, sid: string, files: string[]) {
  const line = (o: object) => JSON.stringify(o);
  const rows = [
    line({ type: 'user', timestamp: FROM, message: { role: 'user', content: 'edit these' } }),
    line({ type: 'assistant', timestamp: TO, message: { role: 'assistant', content: [{ type: 'text', text: 'Edited.' },
      ...files.map((f, k) => ({ type: 'tool_use', id: 'e' + k, name: 'Edit', input: { file_path: f, old_string: 'a', new_string: 'b' } }))] } }),
  ];
  const dir = path.join(sandbox, '.claude', 'projects', 'p');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sid}.jsonl`), rows.join('\n') + '\n');
}
const SID2 = SID.replace('c1a5', 'c2b6');

appBodies.push(['a read whose talk changed or that a newer read replaced is dropped', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, 'globalThis.__lt0=desktop.nova.claudeLastTurn;globalThis.__s0=NOVA.sess;true');
  try {
    writeTurn(sandbox);
    await newClaude(page, 'alpha', SID);
    // the talk changes while Rust reads
    await js(page, "desktop.nova.claudeLastTurn=async s=>{const r=await __lt0(s);NOVA.sess='a later talk';return r};true");
    expect((await show(page, null)).error).toBe('That talk ended, so Nova dropped the read.');
    expect(await js<boolean>(page, 'CD.x===null')).toBe(true);
    await js(page, 'NOVA.sess=__s0;true');
    // two reads at once: the first waits longer, the newer one wins
    await js(page, "globalThis.__n=0;desktop.nova.claudeLastTurn=async s=>{const k=++__n;const r=await __lt0(s);if(k===1)await new Promise(ok=>setTimeout(ok,400));return r};true");
    const both = await js<Ans[]>(page, 'Promise.all([cdAct({},{}),cdAct({},{})])');
    expect(both[0].error).toBe('A newer read of Claude took its place.');
    expect(both[1].ok).toBe(true);
    expect(await js<number>(page, 'CD.x.files.length')).toBe(2);
  } finally {
    await js(page, 'desktop.nova.claudeLastTurn=__lt0;NOVA.sess=__s0;true');
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['paths go to git literally: pathspec magic in a path shows no other file', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, 'globalThis.__gr=[];globalThis.__gr0=desktop.nova.gitRun;desktop.nova.gitRun=(top,args,ms)=>{__gr.push(args);return __gr0(top,args,ms)};true');
  try {
    writeTurn(sandbox); // src/app.js changed; README.md is changed in the sandbox already
    const alpha = path.join(sandbox, 'alpha');
    writeSession(sandbox, SID2, [path.join(alpha, 'src', '*.js'), path.join(alpha, ':(top)README.md')]);
    await newClaude(page, 'alpha', SID2);
    expect((await show(page, null)).ok).toBe(true);
    expect(await js<string[][]>(page, '__gr')).toEqual([['-c', 'core.quotepath=false', 'diff', '--numstat', 'HEAD', '--', ':(literal)src/*.js', ':(literal):(top)README.md']]);
    await expect(page.locator(`${CARD} .ns-cd-f`)).toHaveText(['*.jsno change now', ':(top)README.mdno change now']);
    await page.locator(`${CARD} .ns-cd-f`).nth(0).click();
    await expect(page.locator(`${CARD} .ns-cd-f`).nth(0)).toHaveAttribute('aria-expanded', 'true');
    expect(await js<string[]>(page, '__gr[1]')).toEqual(['-c', 'core.quotepath=false', 'diff', 'HEAD', '--', ':(literal)src/*.js']);
    await expect(page.locator(`${CARD} .ns-cd-x .ns-diff`)).toHaveCount(0);
    await expect(page.locator(`${CARD} .ns-cd-x`)).not.toContainText('alpha');
  } finally {
    await js(page, 'desktop.nova.gitRun=__gr0;true');
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['when git cannot count, the files show their names only', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  try {
    // notes is a plain folder: git diff fails there
    writeSession(sandbox, SID2, [path.join(sandbox, 'notes', 'todo.md')]);
    await newClaude(page, 'notes', SID2);
    expect((await show(page, null)).ok).toBe(true);
    const chip = page.locator(`${CARD} .ns-cd-f`);
    await expect(chip).toHaveText(['todo.md']);
    await expect(chip).not.toHaveClass(/\bnone\b/);
  } finally {
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['two quick clicks on a chip read its diff once', async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, 'globalThis.__gr=[];globalThis.__gr0=desktop.nova.gitRun;desktop.nova.gitRun=(top,args,ms)=>{__gr.push(args);return __gr0(top,args,ms)};true');
  try {
    await readTurn(page, sandbox);
    await js(page, `(()=>{const c=document.querySelector('${CARD} .ns-cd-f');c.click();c.click();return true})()`);
    await expect(page.locator(`${CARD} .ns-cd-f`).nth(0)).toHaveAttribute('aria-expanded', 'true');
    expect(await js<number>(page, "__gr.filter(a=>a.includes('HEAD')&&!a.includes('--numstat')).length")).toBe(1);
  } finally {
    await js(page, 'desktop.nova.gitRun=__gr0;true');
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(["use_app refuses the card's Copy; Jump stays Nova AI's", async (page, errors, sandbox) => {
  await ready(page);
  await reset(page);
  await js(page, "window.__cb=[];window.__cbReal=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{__cb.push(t)}}});true");
  try {
    await readTurn(page, sandbox);
    const never = { error: "Only you copy it: the card's Copy is your click." };
    expect(await js<Ans>(page, `(()=>{NOVA_SEE.refs.set('b9981',document.querySelector('${CARD} [data-cd=copy]'));return novaRunTool('use_app',{action:'press',ref:'b9981'});})()`)).toEqual(never);
    expect(await js<Ans>(page, "novaRunTool('use_app',{action:'press',name:'Copy',where:'cards'})")).toEqual(never);
    expect(await js<string[]>(page, '__cb')).toEqual([]);
    const j = await js<Ans>(page, `(()=>{NOVA_SEE.refs.set('b9982',document.querySelector('${CARD} [data-cd=jump]'));return novaRunTool('use_app',{action:'press',ref:'b9982'});})()`);
    expect(j.error).toBeUndefined();
  } finally {
    await js(page, "Object.defineProperty(navigator,'clipboard',{configurable:true,value:window.__cbReal});true");
    await reset(page);
    dropTurn(sandbox);
  }
  expect(errors).toEqual([]);
}]);

demoBodies.push(['real calls in the demo answer only in the app', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    expect((await show(page, null)).error).toBe(await js<string>(page, 'NOVA_APP_ONLY'));
    expect((await show(page, { summary: 'No read.' })).error).toBe('Read it first: call show claude with no summary.');
    await expect(page.locator(CARD)).toHaveCount(0);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

demoBodies.push(['a card from kept data shows its chips, and a chip opens the diff it holds', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, `CD.x={id:'c1',sess:NOVA.sess,wid:'w0',name:'nebula-app',top:'',from:${JSON.stringify(FROM)},to:${JSON.stringify(TO)},said:'',tools:[],
      tests:{passed:3,failed:0},summary:'',files:[{rel:'src/a.ts',a:4,d:1,diff:[[' ','one'],['-','two'],['+','three']]},{rel:'img/logo.png',a:0,d:0,bin:true}]};nsChip('claude',{asked:true,by:'nova'});nsOpen('claude',{});nsPaintSoon('claude');true`);
    await expect(page.locator(`${CARD} .ns-cd-f`)).toHaveText(['a.ts+4-1', 'logo.pngbinary']);
    await expect(page.locator(`${CARD} .ns-cd-t`)).toHaveText('3 passed · 0 failed');
    await page.locator(`${CARD} .ns-cd-f`).nth(0).click();
    await expect(page.locator(`${CARD} .ns-cd-x .ns-diff span`)).toHaveText([' one', '-two', '+three']);
    // Copy writes each file as its chip shows it: no -0 (the mockup's chip)
    await js(page, "CD.x.summary='S';CD.x.files.push({rel:'src/new.ts',a:7,d:0});true");
    expect(await js<string>(page, 'cdText()')).toBe('S\nsrc/a.ts +4 -1\nimg/logo.png binary\nsrc/new.ts +7');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

for (const [w, tag] of [['app', '@app'], ['demo', '@demo']] as const) {
  test.describe(`Nova AI's What Claude did (${w})`, { tag: [tag, '@novasurface', '@cockpit'] }, () => {
    if (w === 'app') {
      test.describe.configure({ mode: 'serial' });
      // first in the app's run: the page log folds the same message within 2 s
      test('the log has counts only', async ({ app, sandbox }) => {
        const { page } = app;
        await ready(page);
        await reset(page);
        const rust = () => logFiles(sandboxLogs(sandbox)).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'));
        try {
          await readTurn(page, sandbox);
          await expect.poll(async () => {
            await js(page, 'log.flush().then(()=>true)');
            return rust().filter((l) => /claude turn/.test(l) && /op="?read"?/.test(l)).length;
          }, { timeout: 15_000 }).toBeGreaterThan(0);
          const lines = rust().filter((l) => /claude turn/.test(l) && /op="?read"?/.test(l));
          expect(lines.some((l) => /\bfiles=2\b/.test(l))).toBe(true);
          // every line but the shells' spawn lines and Ship's git line (git_run logs its project folder, ruling F16)
          const all = rust().filter((l) => !/\bpty\s+spawn\b/.test(l) && !/\bship\s+git\b/.test(l)).join('\n');
          for (const no of ['SECRET', 'app.js', 'gone.js', 'fixed the start line', 'One test still fails']) expect(all).not.toContain(no);
        } finally {
          await reset(page);
          dropTurn(sandbox);
        }
        expect(app.consoleErrors).toEqual([]);
      });
      for (const [name, body] of appBodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, sandbox));
    } else {
      for (const [name, body] of demoBodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
    }
  });
}
