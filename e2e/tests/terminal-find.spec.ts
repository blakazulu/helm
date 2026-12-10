import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/*
 * Terminal find and Send to Claude, part 2: the last-Enter mark and the output text (tfMark, tfOutput, tfMessage).
 * Part 3: the find strip (Ctrl+F, the title bar icon, find, the toggles, error lines and their ticks, Esc).
 * The shell is silenced (sess.write does nothing) and the screen is written directly, so the same steps run in the
 * demo and in the app.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function newTerm(page: Page): Promise<number> {
  await expect.poll(() => js<boolean>(page, 'tiles.some(t=>t.term)&&typeof tfOutput==="function"'), { timeout: 30_000 }).toBe(true);
  const i = await js<number>(page, "(()=>{const t=createTerm({cwd:rootPath,x:60,y:70,w:700,h:400,link:front,type:null});t.sess.write=()=>{};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};w('\\x1bc');return tiles.indexOf(t);})()");
  await put(page, i, '');
  return i;
}
/* the shell's own output (the real one in the app) is dropped before it reaches the screen, so only these writes show */
/* write to the screen and wait until xterm has parsed it */
const put = (page: Page, i: number, s: string) =>
  page.evaluate(([n, x]) => new Promise<void>((ok) => (globalThis as any).eval(`tiles[${n}]`).rawWrite(x, ok)), [i, s] as [number, string]);
/* the user presses Enter at an idle prompt: type the line, then Enter */
async function enter(page: Page, i: number, line: string) {
  await put(page, i, line);
  await js(page, `(()=>{const t=tiles[${i}];t.state='idle';t.term.input('\\r',true);})()`);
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
      const out = await js<any>(page, `tfOutput(tiles[${i}])`);
      expect(out.text.startsWith('PS C:\\x> echo one')).toBe(true);
      expect(out.text.endsWith('last output')).toBe(true);
      expect(out.cmd).toBe('echo one');
      expect(out.fromTop).toBe(false);
      // an Enter typed while the program works does not move the mark
      await js(page, `(()=>{const t=tiles[${i}];t.state='busy';t.term.input('\\r',true);})()`);
      await put(page, i, 'later line\r\n');
      const out2 = await js<any>(page, `tfOutput(tiles[${i}])`);
      expect(out2.cmd).toBe('echo one');
      expect(out2.text.endsWith('later line')).toBe(true);
    });

    t('450 lines: the last 400 are kept and the message says what was left out', async (page) => {
      const i = await newTerm(page);
      await js(page, `tiles[${i}].term.options.scrollback=5000`);
      await put(page, i, '$ ');
      await enter(page, i, 'seq 450');
      let s = '\r\n';
      for (let n = 1; n <= 450; n++) s += `row ${n}\r\n`;
      await put(page, i, s);
      const out = await js<any>(page, `tfOutput(tiles[${i}])`);
      expect(out.lines).toBe(400);
      expect(out.dropped).toBe(50);
      expect(out.text.endsWith('row 450')).toBe(true);
      const msg = await js<string>(page, `tfMessage(tfOutput(tiles[${i}]),'alpha')`);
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
      const out = await js<any>(page, `tfOutput(tiles[${i}])`);
      expect(out.lines).toBe(2);
      expect(out.text.split('\n')).toEqual(['$ show', long, odd]);
    });

    t('nothing on the alternate screen or before any mark', async (page) => {
      const i = await newTerm(page);
      expect(await js(page, `tfOutput(tiles[${i}])`)).toBeNull();
      await enter(page, i, '$ vim');
      await put(page, i, '\x1b[?1049h');
      expect(await js(page, `tfOutput(tiles[${i}])`)).toBeNull();
      await put(page, i, '\x1b[?1049l');
      expect(await js<boolean>(page, `tfOutput(tiles[${i}])!==null`)).toBe(true);
    });
  });
}

/* a build's output: three error lines (error TS2339, ERR!, Error ... failed) among plain ones */
const BUILD = ['$ npm run build', 'compiling', 'src/a.ts(1,1): error TS2339: nope', 'warning only', 'npm ERR! code 1', 'Error: build failed', 'done'];
const strip = (page: Page, i: number) => js<{ open: boolean; focus: boolean; rows: number; cnt: string; bad: boolean; errs: number[]; ticks: number }>(page,
  `(()=>{const t=tiles[${i}],f=t.tf||{};return{open:tfIsOpen(t),focus:!!f.inp&&document.activeElement===f.inp,rows:t.term.rows,cnt:f.cnt?.textContent??'',
    bad:!!f.inp?.classList.contains('bad'),errs:(f.errs||[]).slice(),ticks:f.tk&&!f.tk.hidden?f.tk.querySelectorAll('i').length:0};})()`);
/* the shell's input is recorded (the shell itself stays silent) */
const spy = (page: Page, i: number) => js(page, `(()=>{const t=tiles[${i}];t.sent=[];t.sess.write=d=>{t.sent.push(d);};})()`);
const sent = (page: Page, i: number) => js<string>(page, `tiles[${i}].sent.join('')`);
async function ctrlF(page: Page, i: number) {
  await js(page, `tiles[${i}].term.focus()`);
  await page.keyboard.press('Control+KeyF');
}
async function openFind(page: Page, i: number) {
  await ctrlF(page, i);
  await expect.poll(() => js<boolean>(page, `!!tiles[${i}].tf?.addon&&tfIsOpen(tiles[${i}])`), { timeout: 10_000 }).toBe(true);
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
      await js(page, `tiles[${i}].tf.inp.setSelectionRange(3,3)`);
      await page.keyboard.press('Control+KeyF');
      expect(await js<number[]>(page, `[tiles[${i}].tf.inp.selectionStart,tiles[${i}].tf.inp.selectionEnd]`)).toEqual([0, 3]);
      expect((await strip(page, i)).focus).toBe(true);
      expect(await js<number>(page, `tiles[${i}].el.querySelectorAll('.tf-strip').length`)).toBe(1);
      expect(await sent(page, i)).not.toContain('\x06');
      // Send and Copy are there, disabled until Task 4 wires them, with a tooltip
      expect(await js<boolean[]>(page, `[...tiles[${i}].tf.el.querySelectorAll('[data-tf=send],[data-tf=copy]')].map(b=>b.disabled&&!!b.title)`)).toEqual([true, true]);
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await strip(page, i)).open).toBe(false);
      const c = await strip(page, i);
      expect(c.rows).toBe(rows0);
      expect(await js<boolean>(page, `tiles[${i}].el.querySelector('.xterm').contains(document.activeElement)`)).toBe(true);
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
      await js(page, `tiles[${i}].el.querySelector('.bar .tf-bb').click()`);
      await expect.poll(() => js<boolean>(page, `!!tiles[${i}].tf?.addon&&tfIsOpen(tiles[${i}])`)).toBe(true);
      expect(await js(page, `tiles[${i}].el.querySelector('.bar .tf-bb').getAttribute('aria-pressed')`)).toBe('true');
      await js(page, `tiles[${i}].el.querySelector('.bar .tf-bb').click()`);
      expect((await strip(page, i)).open).toBe(false);
      // a Claude window has no find icon (one is opened for the check, then closed)
      const a = await js<number>(page, `tiles.indexOf(openAgent(rootPath))`);
      expect(await js<string>(page, `tiles[${a}].kind`)).toBe('agent');
      expect(await js<number>(page, `tiles[${a}].el.querySelectorAll('.tf-bb').length`)).toBe(0);
      await js(page, `closeTile(tiles[${a}])`);
    });

    t('find: the count, next and previous, match case, regular expression and a bad pattern', async (page) => {
      const i = await newTerm(page);
      await put(page, i, BUILD.join('\r\n') + '\r\n');
      await openFind(page, i);
      await typeText(page, 'error');
      // "error" without case: the TS line and "Error: build failed"; typing finds from the bottom (the newest first)
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      expect(await js<number>(page, `tiles[${i}].tf.n`)).toBe(2);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('1 of 2');
      await page.keyboard.press('Shift+Enter');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      // the matches are marked (the add-on's decorations)
      await expect.poll(() => js<number>(page, `tiles[${i}].el.querySelectorAll('.xterm-decoration').length`)).toBeGreaterThan(0);
      // Alt+C: match case, only the lowercase one
      await page.keyboard.press('Alt+KeyC');
      expect(await js(page, `tiles[${i}].tf.el.querySelector('[data-tf=case]').getAttribute('aria-pressed')`)).toBe('true');
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('1 of 1');
      await page.keyboard.press('Alt+KeyC');
      expect(await js(page, `tiles[${i}].tf.el.querySelector('[data-tf=case]').getAttribute('aria-pressed')`)).toBe('false');
      // Alt+R: a regular expression
      await page.keyboard.press('Alt+KeyR');
      expect(await js(page, `tiles[${i}].tf.el.querySelector('[data-tf=regex]').getAttribute('aria-pressed')`)).toBe('true');
      await js(page, `(()=>{const f=tiles[${i}].tf;f.inp.value='ERR!|warn';f.inp.dispatchEvent(new Event('input'));})()`);
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('2 of 2');
      // a bad pattern: the field's error state, no toast
      const toast0 = await js<string>(page, `document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''`);
      await js(page, `(()=>{const f=tiles[${i}].tf;f.inp.value='(err';f.inp.dispatchEvent(new Event('input'));})()`);
      const s = await strip(page, i);
      expect(s.bad).toBe(true);
      expect(await js(page, `tiles[${i}].tf.inp.getAttribute('aria-invalid')`)).toBe('true');
      expect(await js<string>(page, `document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''`)).toBe(toast0);
      // nothing found
      await page.keyboard.press('Alt+KeyR');
      await js(page, `(()=>{const f=tiles[${i}].tf;f.inp.value='zz-nothing-zz';f.inp.dispatchEvent(new Event('input'));})()`);
      await expect.poll(async () => (await strip(page, i)).cnt).toBe('No results');
    });

    t('error lines: a red tick for each, F8 and Shift+F8 move between them', async (page) => {
      const i = await newTerm(page);
      const fill = (n: number) => Array.from({ length: n }, (_, k) => 'line ' + k).join('\r\n');
      await js(page, `tiles[${i}].term.options.scrollback=5000`);
      await put(page, i, [BUILD[0], fill(80), BUILD[2], fill(80), BUILD[4], fill(80), BUILD[5], fill(80)].join('\r\n') + '\r\n');
      await openFind(page, i);
      const s = await strip(page, i);
      expect(s.errs.length).toBe(3);
      expect(s.ticks).toBe(3);
      const shown = (l: number) => js<boolean>(page, `(()=>{const t=tiles[${i}],b=t.term.buffer.active;return ${l}>=b.viewportY&&${l}<b.viewportY+t.term.rows;})()`);
      // scrolled to the top first, F8 goes to the first error line, again to the second, Shift+F8 back
      await js(page, `tiles[${i}].term.scrollToTop()`);
      await page.keyboard.press('F8');
      expect(await shown(s.errs[0])).toBe(true);
      await page.keyboard.press('F8');
      expect(await shown(s.errs[1])).toBe(true);
      expect(await shown(s.errs[0])).toBe(false);
      await page.keyboard.press('Shift+F8');
      expect(await shown(s.errs[0])).toBe(true);
      expect(await js<string>(page, `tiles[${i}].tf.el.querySelector('[data-tf=err] span').textContent`)).toBe('Error 1 of 3');
      // new output while open: rescanned within about a second, never per chunk
      await put(page, i, 'fatal: not a git repository\r\n');
      await expect.poll(async () => (await strip(page, i)).ticks, { timeout: 3000 }).toBe(4);
      // closing takes the ticks away
      await page.keyboard.press('Escape');
      expect((await strip(page, i)).ticks).toBe(0);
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
