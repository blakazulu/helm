import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { lines, permission, realIdle, working } from '../fixtures/tui-samples';

/*
 * Terminal find and Send to Claude, part 2: the last-Enter mark and the output text (tfMark, tfOutput, tfMessage).
 * Part 3: the find strip (Ctrl+F, the title bar icon, find, the toggles, error lines and their ticks, Esc).
 * Part 4: Send output to Claude and Copy output (one, several and no Claude windows, a question up, the clipboard).
 * The shell is silenced (sess.write does nothing) and the screen is written directly, so the same steps run in the
 * demo and in the app.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

/* a silenced terminal in cwd (a page expression; the sidebar folder by default) */
async function newTerm(page: Page, cwd = 'rootPath'): Promise<number> {
  await expect.poll(() => js<boolean>(page, 'tiles.some(t=>t.term)&&typeof tfOutput==="function"'), { timeout: 30_000 }).toBe(true);
  const i = await js<number>(page, "(()=>{const t=createTerm({cwd:"+cwd+",x:60,y:70,w:700,h:400,link:front,type:null});t.sess.write=()=>{};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};w('\\x1bc');return (globalThis.__tfT||=[]).push(t)-1;})()");
  await put(page, i, '');
  return i;
}
/* the shell's own output (the real one in the app) is dropped before it reaches the screen, so only these writes show */
/* write to the screen and wait until xterm has parsed it */
const put = (page: Page, i: number, s: string) =>
  page.evaluate(([n, x]) => new Promise<void>((ok) => (globalThis as any).eval(`__tfT[${n}]`).rawWrite(x, ok)), [i, s] as [number, string]);
/* the user presses Enter at an idle prompt: type the line, then Enter */
async function enter(page: Page, i: number, line: string) {
  await put(page, i, line);
  await js(page, `(()=>{const t=__tfT[${i}];t.state='idle';t.term.input('\\r',true);})()`);
}

for (const [tag, name] of [['@demo', 'demo'], ['@app', 'app']] as const) {
  test.describe(`terminal output text (${name})`, { tag: [tag, '@terminal'] }, () => {
    const t = (title: string, run: (page: Page) => Promise<void>) =>
      name === 'demo'
        ? test(title, async ({ preview }) => run(preview.page))
        : test(title, async ({ app }) => run(app.page));

    t('starts with the command line, ends with the last output line; Enter while busy keeps the mark', async (page) => {
      const i = await newTerm(page);
      await put(page, i, 'PS C:\\x> ');
      await enter(page, i, 'echo one');
      await put(page, i, '\r\none\r\nlast output\r\n');
      const out = await js<any>(page, `tfOutput(__tfT[${i}])`);
      expect(out.text.startsWith('PS C:\\x> echo one')).toBe(true);
      expect(out.text.endsWith('last output')).toBe(true);
      expect(out.cmd).toBe('echo one');
      expect(out.fromTop).toBe(false);
      // an Enter typed while the program works does not move the mark
      await js(page, `(()=>{const t=__tfT[${i}];t.state='busy';t.term.input('\\r',true);})()`);
      await put(page, i, 'later line\r\n');
      const out2 = await js<any>(page, `tfOutput(__tfT[${i}])`);
      expect(out2.cmd).toBe('echo one');
      expect(out2.text.endsWith('later line')).toBe(true);
    });

    t('450 lines: the last 400 are kept and the message says what was left out', async (page) => {
      const i = await newTerm(page);
      await js(page, `__tfT[${i}].term.options.scrollback=5000`);
      await put(page, i, '$ ');
      await enter(page, i, 'seq 450');
      let s = '\r\n';
      for (let n = 1; n <= 450; n++) s += `row ${n}\r\n`;
      await put(page, i, s);
      const out = await js<any>(page, `tfOutput(__tfT[${i}])`);
      expect(out.lines).toBe(400);
      expect(out.dropped).toBe(50);
      expect(out.text.endsWith('row 450')).toBe(true);
      const msg = await js<string>(page, `tfMessage(tfOutput(__tfT[${i}]),'alpha')`);
      expect(msg.startsWith('Output of `seq 450` in alpha:\n```\n(50 earlier lines left out)')).toBe(true);
      expect(msg.endsWith('\n```')).toBe(true);
    });

    t('a wrapped long line is one line; CJK, emoji and a path with spaces come back exactly', async (page) => {
      const i = await newTerm(page);
      await put(page, i, '$ ');
      await enter(page, i, 'show');
      const long = 'x'.repeat(300);
      const odd = '日本語 😀 C:\\Program Files\\x y';
      await put(page, i, `\r\n${long}\r\n${odd}\r\n`);
      const out = await js<any>(page, `tfOutput(__tfT[${i}])`);
      expect(out.lines).toBe(2);
      expect(out.text.split('\n')).toEqual(['$ show', long, odd]);
    });

    t('nothing on the alternate screen or before any mark', async (page) => {
      const i = await newTerm(page);
      expect(await js(page, `tfOutput(__tfT[${i}])`)).toBeNull();
      await enter(page, i, '$ vim');
      await put(page, i, '\x1b[?1049h');
      expect(await js(page, `tfOutput(__tfT[${i}])`)).toBeNull();
      await put(page, i, '\x1b[?1049l');
      expect(await js<boolean>(page, `tfOutput(__tfT[${i}])!==null`)).toBe(true);
    });

    t('a command Helm types itself when it opens a terminal (Start of a dev server, a script) sets the mark', async (page) => {
      await expect.poll(() => js<boolean>(page, 'tiles.some(t=>t.term)&&typeof tfOutput==="function"'), { timeout: 30_000 }).toBe(true);
      // the shell's input is recorded, so the command is never run; the shell's first output still starts it
      const i = await js<number>(page, "(()=>{const t=createTerm({cwd:rootPath,x:80,y:90,w:700,h:400,link:front,type:null,run:'echo qq-run'});t.ranW='';t.sess.write=d=>{t.ranW+=d;};return (globalThis.__tfT||=[]).push(t)-1;})()");
      await expect.poll(() => js<string>(page, `__tfT[${i}].ranW`), { timeout: 20_000 }).toContain('echo qq-run\r');
      expect(await js<boolean>(page, `!!__tfT[${i}].tf?.mark&&!__tfT[${i}].tf.mark.isDisposed`)).toBe(true);
      expect(await js<boolean>(page, `tfOutput(__tfT[${i}])!==null`)).toBe(true);
    });

    t('the command drops only the prompt; the fence is longer than any backtick run in the output', async (page) => {
      await expect.poll(() => js<boolean>(page, 'typeof tfCmd==="function"'), { timeout: 30_000 }).toBe(true);
      expect(await js<string>(page, `tfCmd('PS C:\\\\x> echo a > b.txt')`)).toBe('echo a > b.txt');
      expect(await js<string>(page, `tfCmd('me@box:~/shop$ echo $ x')`)).toBe('echo $ x');
      expect(await js<string>(page, `tfCmd('npm test')`)).toBe('npm test');
      const msg = await js<string>(page, "tfMessage({text:'$ show\\nsee `````five````` here',lines:1,dropped:0,fromTop:false,cmd:'show'},'shop')");
      expect(msg).toBe('Output of `show` in shop:\n``````\n$ show\nsee `````five````` here\n``````');
      expect(await js<string>(page, "tfMessage({text:'$ x\\nplain',lines:1,dropped:0,fromTop:false,cmd:'x'},'p')")).toBe('Output of `x` in p:\n```\n$ x\nplain\n```');
    });
  });
}

/* a build's output: three error lines (error TS2339, ERR!, Error ... failed) among plain ones */
const BUILD = ['$ npm run build', 'compiling', 'src/a.ts(1,1): error TS2339: nope', 'warning only', 'npm ERR! code 1', 'Error: build failed', 'done'];
const strip = (page: Page, i: number) => js<{ open: boolean; focus: boolean; rows: number; cnt: string; bad: boolean; errs: number[]; ticks: number }>(page,
  `(()=>{const t=__tfT[${i}],f=t.tf||{};return{open:tfIsOpen(t),focus:!!f.inp&&document.activeElement===f.inp,rows:t.term.rows,cnt:f.cnt?.textContent??'',
    bad:!!f.inp?.classList.contains('bad'),errs:(f.errs||[]).slice(),ticks:f.tk&&!f.tk.hidden?f.tk.querySelectorAll('i').length:0};})()`);
/* the shell's input is recorded (the shell itself stays silent) */
const spy = (page: Page, i: number) => js(page, `(()=>{const t=__tfT[${i}];t.sent=[];t.sess.write=d=>{t.sent.push(d);};})()`);
const sent = (page: Page, i: number) => js<string>(page, `__tfT[${i}].sent.join('')`);
async function ctrlF(page: Page, i: number) {
  await js(page, `__tfT[${i}].term.focus()`);
  await page.keyboard.press('Control+KeyF');
}
async function openFind(page: Page, i: number) {
  await ctrlF(page, i);
  await expect.poll(() => js<boolean>(page, `!!__tfT[${i}].tf?.addon&&tfIsOpen(__tfT[${i}])`), { timeout: 10_000 }).toBe(true);
}

for (const [tag, name] of [['@demo', 'demo'], ['@app', 'app']] as const) {
  test.describe(`terminal find strip (${name})`, { tag: [tag, '@terminal'] }, () => {
    const t = (title: string, run: (page: Page) => Promise<void>) =>
      name === 'demo'
        ? test(title, async ({ preview }) => run(preview.page))
        : test(title, async ({ app }) => run(app.page));

    t('Ctrl+F opens the strip with the field focused, fewer rows, and never reaches the shell; Esc closes it', async (page) => {
      const i = await newTerm(page);
      await spy(page, i);
      const rows0 = (await strip(page, i)).rows;
      const insp0 = await js<boolean>(page, 'INSP.open');
      await openFind(page, i);
      const s = await strip(page, i);
      expect(s.focus).toBe(true);
      expect(s.rows).toBeLessThan(rows0);
      // the terminal's Ctrl+F stops there: the page's own Ctrl+F (a PDF's search, file.find) never sees it
      expect(await js<boolean>(page, 'INSP.open')).toBe(insp0);
      // Ctrl+F again inside the field selects its text (and is never the browser's find)
      await typeText(page, 'abc');
      await js(page, `__tfT[${i}].tf.inp.setSelectionRange(3,3)`);
      await page.keyboard.press('Control+KeyF');
      expect(await js<number[]>(page, `[__tfT[${i}].tf.inp.selectionStart,__tfT[${i}].tf.inp.selectionEnd]`)).toEqual([0, 3]);
      expect((await strip(page, i)).focus).toBe(true);
      expect(await js<number>(page, `__tfT[${i}].el.querySelectorAll('.tf-strip').length`)).toBe(1);
      expect(await sent(page, i)).not.toContain('\x06');
      // Send and Copy are there, disabled (with a tooltip) until an Enter in this terminal
      expect(await js<boolean[]>(page, `[...__tfT[${i}].tf.el.querySelectorAll('[data-tf=send],[data-tf=copy]')].map(b=>b.disabled&&!!b.dataset.tip)`)).toEqual([true, true]);
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await strip(page, i)).open).toBe(false);
      const c = await strip(page, i);
      expect(c.rows).toBe(rows0);
      expect(await js<boolean>(page, `__tfT[${i}].el.querySelector('.xterm').contains(document.activeElement)`)).toBe(true);
      expect(await sent(page, i)).not.toContain('\x06');
    });

    t('on the alternate screen Ctrl+F reaches the program and no strip opens', async (page) => {
      const i = await newTerm(page);
      await spy(page, i);
      await put(page, i, '\x1b[?1049h');
      await ctrlF(page, i);
      await expect.poll(() => sent(page, i)).toContain('\x06');
      expect((await strip(page, i)).open).toBe(false);
      await put(page, i, '\x1b[?1049l');
    });

    t('the title bar icon opens and closes it', async (page) => {
      const i = await newTerm(page);
      await js(page, `__tfT[${i}].el.querySelector('.bar .tf-bb').click()`);
      await expect.poll(() => js<boolean>(page, `!!__tfT[${i}].tf?.addon&&tfIsOpen(__tfT[${i}])`)).toBe(true);
      expect(await js(page, `__tfT[${i}].el.querySelector('.bar .tf-bb').getAttribute('aria-pressed')`)).toBe('true');
      await js(page, `__tfT[${i}].el.querySelector('.bar .tf-bb').click()`);
      expect((await strip(page, i)).open).toBe(false);
      // a Claude window has no find icon (one is opened for the check, then closed)
      const a = await js<number>(page, `(globalThis.__tfT||=[]).push(openAgent(rootPath))-1`);
      expect(await js<string>(page, `__tfT[${a}].kind`)).toBe('agent');
      expect(await js<number>(page, `__tfT[${a}].el.querySelectorAll('.tf-bb').length`)).toBe(0);
      await js(page, `closeTile(__tfT[${a}])`);
    });

    t('find: the count, next and previous, match case, regular expression and a bad pattern', async (page) => {
      const i = await newTerm(page);
      await put(page, i, BUILD.join('\r\n') + '\r\n');
      await openFind(page, i);
      await typeText(page, 'error');
      // "error" without case: the TS line and "Error: build failed"; typing finds from the bottom (the newest first)
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      expect(await js<number>(page, `__tfT[${i}].tf.n`)).toBe(2);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('1 of 2');
      await page.keyboard.press('Shift+Enter');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      // the matches are marked (the add-on's decorations)
      await expect.poll(() => js<number>(page, `__tfT[${i}].el.querySelectorAll('.xterm-decoration').length`)).toBeGreaterThan(0);
      // Alt+C: match case, only the lowercase one
      await page.keyboard.press('Alt+KeyC');
      expect(await js(page, `__tfT[${i}].tf.el.querySelector('[data-tf=case]').getAttribute('aria-pressed')`)).toBe('true');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('1 of 1');
      await page.keyboard.press('Alt+KeyC');
      expect(await js(page, `__tfT[${i}].tf.el.querySelector('[data-tf=case]').getAttribute('aria-pressed')`)).toBe('false');
      // Alt+R: a regular expression
      await page.keyboard.press('Alt+KeyR');
      expect(await js(page, `__tfT[${i}].tf.el.querySelector('[data-tf=regex]').getAttribute('aria-pressed')`)).toBe('true');
      await js(page, `(()=>{const f=__tfT[${i}].tf;f.inp.value='ERR!|warn';f.inp.dispatchEvent(new Event('input'));})()`);
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      // a bad pattern: the field's error state, no toast
      const toast0 = await js<string>(page, `document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''`);
      await js(page, `(()=>{const f=__tfT[${i}].tf;f.inp.value='(err';f.inp.dispatchEvent(new Event('input'));})()`);
      const s = await strip(page, i);
      expect(s.bad).toBe(true);
      expect(await js(page, `__tfT[${i}].tf.inp.getAttribute('aria-invalid')`)).toBe('true');
      expect(await js<string>(page, `document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''`)).toBe(toast0);
      // nothing found
      await page.keyboard.press('Alt+KeyR');
      await js(page, `(()=>{const f=__tfT[${i}].tf;f.inp.value='zz-nothing-zz';f.inp.dispatchEvent(new Event('input'));})()`);
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('No results');
    });

    t('error lines: a red tick for each, F8 and Shift+F8 move between them', async (page) => {
      const i = await newTerm(page);
      const fill = (n: number) => Array.from({ length: n }, (_, k) => 'line ' + k).join('\r\n');
      await js(page, `__tfT[${i}].term.options.scrollback=5000`);
      await put(page, i, [BUILD[0], fill(80), BUILD[2], fill(80), BUILD[4], fill(80), BUILD[5], fill(80)].join('\r\n') + '\r\n');
      await openFind(page, i);
      const s = await strip(page, i);
      expect(s.errs.length).toBe(3);
      expect(s.ticks).toBe(3);
      const shown = (l: number) => js<boolean>(page, `(()=>{const t=__tfT[${i}],b=t.term.buffer.active;return ${l}>=b.viewportY&&${l}<b.viewportY+t.term.rows;})()`);
      // scrolled to the top first, F8 goes to the first error line, again to the second, Shift+F8 back
      await js(page, `__tfT[${i}].term.scrollToTop()`);
      await page.keyboard.press('F8');
      expect(await shown(s.errs[0])).toBe(true);
      await page.keyboard.press('F8');
      expect(await shown(s.errs[1])).toBe(true);
      expect(await shown(s.errs[0])).toBe(false);
      await page.keyboard.press('Shift+F8');
      expect(await shown(s.errs[0])).toBe(true);
      expect(await js<string>(page, `__tfT[${i}].tf.el.querySelector('[data-tf=err] span').textContent`)).toBe('Error 1 of 3');
      // new output while open: rescanned within about a second, never per chunk
      await put(page, i, 'fatal: not a git repository\r\n');
      await expect.poll(async () => (await strip(page, i)).ticks, { timeout: 3000 }).toBe(4);
      // closing takes the ticks away
      await page.keyboard.press('Escape');
      expect((await strip(page, i)).ticks).toBe(0);
    });

    t('many error lines: at most 200 ticks, spread evenly; the scan of 10,000 lines is timed', async (page) => {
      const i = await newTerm(page);
      await js(page, `__tfT[${i}].term.options.scrollback=12000`);
      let s = '';
      for (let n = 0; n < 10_000; n++) s += (n % 10 === 5 ? `error ${n} failed here` : `plain line ${n} of the history`) + '\r\n';
      await put(page, i, s);
      await openFind(page, i);
      const r = await js<{ errs: number; ticks: number; first: string; last: string }>(page,
        `(()=>{const f=__tfT[${i}].tf,ts=f.tk.querySelectorAll('i');return{errs:f.errs.length,ticks:ts.length,first:ts[0].dataset.k,last:ts[ts.length-1].dataset.k};})()`);
      expect(r.errs).toBe(1000);
      expect(r.ticks).toBe(200);
      expect([r.first, r.last]).toEqual(['0', '999']);
      const ms = await js<number>(page, `(()=>{const t=__tfT[${i}];tfScan(t);const t0=performance.now();for(let k=0;k<10;k++)tfScan(t);return (performance.now()-t0)/10;})()`);
      console.log(`[tfScan] ${name}: ${ms.toFixed(2)} ms for ${await js<number>(page, `__tfT[${i}].term.buffer.normal.length`)} lines`);
      test.info().annotations.push({ type: 'tfScan ms', description: ms.toFixed(2) });
    });

    t('nothing logged contains the query', async (page) => {
      const i = await newTerm(page);
      await put(page, i, 'qq-secret-find-qq here\r\n');
      await openFind(page, i);
      await typeText(page, 'qq-secret-find-qq');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('1 of 1');
      await page.keyboard.press('Enter');
      await expect.poll(() => js<boolean>(page, `log.text().includes('term  find')`), { timeout: 3000 }).toBe(true);
      expect(await js<boolean>(page, `log.text().includes('qq-secret-find-qq')`)).toBe(false);
    });
  });
}

/* ---- Send output to Claude, Copy output ----
   A Claude window is cut off from its program the same way as the terminals above (the demo's scripted Claude or the
   app's fake one): the test draws Claude Code's screens (tui-samples, with bracketed paste on, as Claude Code turns it
   on) and records what Helm writes to it. */
const ESC = '\x1b';
const screen = (s: string, paste = true) => (paste ? `${ESC}[?2004h` : '') + `${ESC}[2J${ESC}[3J${ESC}[H` + lines(s).join('\r\n');
const OWN = "t=>{t.sent=[];t.sess.write=d=>{t.sent.push(d);};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};return t;}";
/* what Helm wrote to a Claude window, without its redraw requests (Ctrl+L under blank space) */
const wrote = (page: Page, expr: string) => js<string[]>(page, `(${expr}).sent.filter(d=>d!=='\\x0c')`);
const pasted = (msg: string) => `${ESC}[200~${msg.replace(/\n/g, '\r')}${ESC}[201~`;
const toastText = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");
async function noClaude(page: Page) {
  await js(page, "tiles.filter(t=>t.kind==='agent').forEach(t=>closeTile(t));true");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(0);
}
/* the projects, sorted, as paths */
async function projects(page: Page): Promise<string[]> {
  await expect.poll(() => js<number>(page, 'REPOS.size'), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  return js<string[]>(page, '[...REPOS.values()].map(r=>r.top).sort()');
}
/* In the app, makeAgent types the Claude start command into the window's shell 600 ms after its first output, through
   the same sess.write the test records (the demo has no such write): wait for it (bounded), then forget it, so what is
   recorded is Helm's own writes only. */
const START = "d=>d.endsWith('\\r')&&!d.startsWith('\\x1b')";
async function started(page: Page, i: number) {
  if (!(await js<boolean>(page, 'IN_TAURI'))) return;
  await expect.poll(() => js<boolean>(page, `__tfT[${i}].sent.some(${START})`), { timeout: 20_000 }).toBe(true);
  await js(page, `__tfT[${i}].sent=[];true`);
}
/* a Claude window in dir, idle at its input box (paste: bracketed paste on, as Claude Code turns it on) */
async function newClaude(page: Page, dir: string, paste = true): Promise<number> {
  const i = await js<number>(page, `(globalThis.__tfT||=[]).push((${OWN})(openAgent(${JSON.stringify(dir)},{cmd:CK.agentCmd(),w:900,h:420})))-1`);
  await started(page, i);
  await put(page, i, screen(realIdle, paste));
  await expect.poll(() => js<boolean>(page, `AGP.screen(ckLines(__tfT[${i}])).box`)).toBe(true);
  return i;
}
/* a terminal in dir that ran a command with two lines of output, its strip open */
async function ranBuild(page: Page, dir: string | null): Promise<number> {
  const i = await newTerm(page, dir ? JSON.stringify(dir) : 'rootPath');
  await put(page, i, '$ ');
  await enter(page, i, 'npm run qqbuild');
  await put(page, i, '\r\nqq-secret-out-qq\r\nbuild done\r\n');
  await openFind(page, i);
  return i;
}
const message = (page: Page, i: number) => js<string>(page, `tfMessage(tfOutput(__tfT[${i}]),ckName(__tfT[${i}]))`);
const click = (page: Page, i: number, k: 'send' | 'copy') => js(page, `__tfT[${i}].tf.el.querySelector('[data-tf=${k}]').click()`);
const menuNames = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('.menu .mi .nm')].map(e=>e.textContent)");

for (const [tag, name] of [['@demo', 'demo'], ['@app', 'app']] as const) {
  test.describe(`terminal Send and Copy (${name})`, { tag: [tag, '@terminal', '@cockpit'] }, () => {
    const t = (title: string, run: (page: Page) => Promise<void>) =>
      name === 'demo'
        ? test(title, async ({ preview }) => run(preview.page))
        : test(title, async ({ app }) => run(app.page));

    t('Send and Copy are disabled before any Enter and on the alternate screen', async (page) => {
      const i = await newTerm(page);
      await openFind(page, i);
      const state = () => js<[boolean, string][]>(page, `[...__tfT[${i}].tf.el.querySelectorAll('[data-tf=send],[data-tf=copy]')].map(b=>[b.disabled,b.dataset.tip])`);
      for (const [off, tip] of await state()) {
        expect(off).toBe(true);
        expect(tip).toContain('Press Enter in this terminal first');
      }
      await put(page, i, '$ ');
      await enter(page, i, 'ls');
      expect((await state()).map((x) => x[0])).toEqual([false, false]);
      await put(page, i, '\x1b[?1049h');
      await expect.poll(async () => (await state()).map((x) => x[0])).toEqual([true, true]);
      await put(page, i, '\x1b[?1049l');
      await expect.poll(async () => (await state()).map((x) => x[0])).toEqual([false, false]);
    });

    t('one Claude window in the project: one bracketed paste, no Enter, the exact toast; text in its box: still pasted', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const c = await newClaude(page, proj);
      const i = await ranBuild(page, proj);
      const msg = await message(page, i);
      expect(msg).toBe('Output of `npm run qqbuild` in ' + pname + ':\n```\n$ npm run qqbuild\nqq-secret-out-qq\nbuild done\n```');
      await click(page, i, 'send');
      await expect.poll(() => wrote(page, `__tfT[${c}]`)).toEqual([pasted(msg)]);
      await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${pname}`);
      // Enter is never pressed: nothing more comes
      await page.waitForTimeout(500);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([pasted(msg)]);
      // the Claude window comes to the front with the keys
      expect(await js<boolean>(page, `front===__tfT[${c}]&&__tfT[${c}].el.contains(document.activeElement)`)).toBe(true);
      // text already typed in Claude's box: pasted anyway, where the cursor is
      await put(page, c, screen(realIdle.replace('Try "how does <filepath> work?"', 'half typed')));
      await js(page, `__tfT[${c}].ckLine='half typed'`);
      const r = await js<{ ok?: boolean }>(page, `tfSend(__tfT[${i}])`);
      expect(r.ok).toBe(true);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([pasted(msg), pasted(msg)]);
      // the log has counts only: never the output or the command
      expect(await js<boolean>(page, `log.text().includes('send output')`)).toBe(true);
      expect(await js<boolean>(page, `log.text().includes('qq-secret-out-qq')||log.text().includes('qqbuild')`)).toBe(false);
    });

    if (name === 'demo')
      t('a Claude window that takes no pastes: one line, no line break, the same toast', async (page) => {
        await noClaude(page);
        const [proj] = await projects(page);
        const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
        const c = await newClaude(page, proj, false);
        expect(await js<boolean>(page, `__tfT[${c}].term.modes.bracketedPasteMode`)).toBe(false);
        const i = await ranBuild(page, proj);
        const msg = await message(page, i);
        await click(page, i, 'send');
        await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${pname}`);
        const w = await wrote(page, `__tfT[${c}]`);
        expect(w).toEqual([msg.replace(/\s*\n\s*/g, ' ').trim() + ' ']);
        expect(w[0]).not.toMatch(/[\r\n]/);
        await page.waitForTimeout(500);
        expect(await wrote(page, `__tfT[${c}]`)).toEqual(w);
      });

    t('a Claude window showing a question: refused with a toast, nothing written', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const c = await newClaude(page, proj);
      await put(page, c, screen(permission));
      const i = await ranBuild(page, proj);
      await click(page, i, 'send');
      await expect.poll(() => toastText(page)).toContain('is asking you something');
      expect(await toastText(page)).toContain('Nothing was typed');
      expect(await js<string>(page, `__tfT[${c}].ag.st`)).toBe('waiting');
      await page.waitForTimeout(500);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([]);
    });

    t('two Claude windows in the project: the menu lists both, newest first, and the pick gets it', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const c1 = await newClaude(page, proj);
      const c2 = await newClaude(page, proj);
      const i = await ranBuild(page, proj);
      const msg = await message(page, i);
      await click(page, i, 'send');
      await expect.poll(() => menuNames(page)).toEqual([pname, pname, `Open Claude in ${pname} and send`]);
      // newest first: the second item is the older window
      await page.locator('.menu .mi').nth(1).dispatchEvent('click');
      await expect.poll(() => wrote(page, `__tfT[${c1}]`)).toEqual([pasted(msg)]);
      expect(await wrote(page, `__tfT[${c2}]`)).toEqual([]);
      await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${pname}`);
    });

    t('no Claude window: "Open Claude in <project> and send" opens one and it gets the paste once idle', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const i = await ranBuild(page, proj);
      const msg = await message(page, i);
      // the new window is cut off from its program like the others, and shows Claude idle a moment later: in the app
      // only once the start command went in (then forgotten, as started() does), at most 20 s; the demo after 300 ms
      await js(page, `window.__oa=openAgent;openAgent=(...a)=>{const t=(${OWN})(__oa(...a));window.__opened=t;const t0=Date.now();
        const iv=setInterval(()=>{if(IN_TAURI&&!t.sent.some(${START})&&Date.now()-t0<20000)return;clearInterval(iv);t.sent=[];t.rawWrite(${JSON.stringify(screen(realIdle))});},300);return t;};true`);
      try {
        await click(page, i, 'send');
        await expect.poll(() => menuNames(page)).toEqual([`Open Claude in ${pname} and send`]);
        await page.locator('.menu .mi').first().dispatchEvent('click');
        // a second Send while this one waits for Claude to start does nothing (no menu, nothing more)
        expect(await js<string>(page, `tfSend(__tfT[${i}]).then(r=>r.error)`)).toContain('still sending');
        // (the picked menu may still be fading out: no menu is open)
        expect(await js<boolean>(page, 'menu===null')).toBe(true);
        await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(1);
        expect(await js<boolean>(page, `FS.norm(window.__opened.cwd)===FS.norm(__tfT[${i}].cwd)`)).toBe(true);
        await expect.poll(() => wrote(page, 'window.__opened'), { timeout: 15_000 }).toEqual([pasted(msg)]);
        await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${pname}`);
      } finally {
        await js(page, 'openAgent=window.__oa;delete window.__oa;delete window.__opened;true');
      }
    });

    t('a terminal outside any project with two Claude windows: the menu lists both plus "Open Claude here and send"', async (page) => {
      await noClaude(page);
      const [p1, p2] = await projects(page);
      const [n1, n2] = await js<string[]>(page, `[baseName(${JSON.stringify(p1)}),baseName(${JSON.stringify(p2)})]`);
      expect(await js(page, 'projOf(rootPath)')).toBeNull();
      const c1 = await newClaude(page, p1);
      const c2 = await newClaude(page, p2);
      const i = await ranBuild(page, null);
      const msg = await message(page, i);
      await click(page, i, 'send');
      await expect.poll(() => menuNames(page)).toEqual([n2, n1, 'Open Claude here and send']);
      await page.locator('.menu .mi').first().dispatchEvent('click');
      await expect.poll(() => wrote(page, `__tfT[${c2}]`)).toEqual([pasted(msg)]);
      expect(await wrote(page, `__tfT[${c1}]`)).toEqual([]);
      await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${n2}`);
    });

    t('a working Claude: Send waits, a second Send does nothing, and the paste goes in once Claude is done', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const c = await newClaude(page, proj);
      await put(page, c, screen(working));
      const i = await ranBuild(page, proj);
      const msg = await message(page, i);
      await click(page, i, 'send');
      await expect.poll(() => toastText(page)).toBe(`Waiting for Claude in ${pname} to finish`);
      expect(await js<string>(page, `__tfT[${c}].ag.st`)).toBe('working');
      expect(await js<string>(page, `tfSend(__tfT[${i}]).then(r=>r.error)`)).toContain('still sending');
      await click(page, i, 'send');
      await page.waitForTimeout(900);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([]);
      // Claude is done: one paste (the second Send added nothing), then the toast
      await put(page, c, screen(realIdle));
      await expect.poll(() => wrote(page, `__tfT[${c}]`), { timeout: 5000 }).toEqual([pasted(msg)]);
      await expect.poll(() => toastText(page)).toBe(`Sent 2 lines to Claude in ${pname}`);
      await page.waitForTimeout(600);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([pasted(msg)]);
      // and Send is free again afterwards
      expect(await js<boolean>(page, `!__tfT[${i}].tfSending`)).toBe(true);
    });

    t('a working Claude that then shows a menu: nothing typed, a toast', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const c = await newClaude(page, proj);
      await put(page, c, screen(working));
      const i = await ranBuild(page, proj);
      await click(page, i, 'send');
      await expect.poll(() => toastText(page)).toBe(`Waiting for Claude in ${pname} to finish`);
      await put(page, c, screen(permission));
      await expect.poll(() => toastText(page), { timeout: 5000 }).toContain('is asking you something');
      expect(await toastText(page)).toContain('Nothing was typed');
      await page.waitForTimeout(600);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([]);
    });

    t('a working Claude: a prompt the user sends while Send waits calls Send off', async (page) => {
      await noClaude(page);
      const [proj] = await projects(page);
      const pname = await js<string>(page, `baseName(${JSON.stringify(proj)})`);
      const c = await newClaude(page, proj);
      await put(page, c, screen(working));
      const i = await ranBuild(page, proj);
      await click(page, i, 'send');
      await expect.poll(() => toastText(page)).toBe(`Waiting for Claude in ${pname} to finish`);
      // the user's own prompt (what ckTyped counts for an Enter on typed text)
      await js(page, `__tfT[${c}].ckPrompts=(__tfT[${c}].ckPrompts||0)+1`);
      await expect.poll(() => toastText(page), { timeout: 5000 }).toContain('a prompt yourself');
      await put(page, c, screen(realIdle));
      await page.waitForTimeout(900);
      expect(await wrote(page, `__tfT[${c}]`)).toEqual([]);
      expect(await js<boolean>(page, `!__tfT[${i}].tfSending`)).toBe(true);
    });

    t('Copy puts the same text on the clipboard; the log has counts only', async (page) => {
      const i = await ranBuild(page, null);
      const msg = await message(page, i);
      // the Windows clipboard is clipboard.spec.ts's alone: the page's clipboard is recorded instead
      await js(page, "Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:s=>{window.__clip=s;return Promise.resolve();}});true");
      try {
        await click(page, i, 'copy');
        await expect.poll(() => js<string>(page, 'window.__clip')).toBe(msg);
        await expect.poll(() => toastText(page)).toBe('Copied 2 lines');
        expect(await js<boolean>(page, `log.text().includes('copy output')`)).toBe(true);
        expect(await js<boolean>(page, `log.text().includes('qq-secret-out-qq')||log.text().includes('qqbuild')`)).toBe(false);
      } finally {
        await js(page, "delete navigator.clipboard.writeText;delete window.__clip;true");
      }
    });
  });
}
