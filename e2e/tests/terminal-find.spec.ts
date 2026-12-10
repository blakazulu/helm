import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Terminal find and Send to Claude, part 2: the last-Enter mark and the output text (tfMark, tfOutput, tfMessage).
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
