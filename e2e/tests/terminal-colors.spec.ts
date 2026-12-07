import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Cells with the default background stay see-through on the GPU renderer, whatever flags they carry. xterm's WebGL
 * renderer used to paint a run of dim, italic, linked or curly-underlined cells as a box of the theme background at
 * full opacity: Helm's background is transparent, so Claude Code's prompt placeholder ("Try ..."), its status rows and
 * its /rc link sat on black boxes. Explicit backgrounds (ANSI, 256 and true color, black included), inverse video and
 * dim text on a color keep their boxes and colors.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World, info: TestInfo) => Promise<void>;
const bodies: [string, Body][] = [];

// What Claude Code 2.1 writes for its idle screen (recorded from its pty): the dim placeholder, the /rc link and
// a status row with dim runs.
const CLAUDE = [
  '\x1b[38;2;136;136;136m────────────────────────────────────────\x1b[m',
  '❯ \x1b[2mTry "fix typecheck errors"\x1b[22m',
  '\x1b[38;2;153;153;153mC:\\Code · \x1b[38;2;78;186;101m\x1b]8;id=u-1;https://claude.ai/code\x1b\\/rc\x1b[m\x1b]8;;\x1b\\',
  '    \x1b[36m⬡ \x1b[1mFable 5.2\x1b[38;2;153;153;153m\x1b[22m   \x1b[2m▕\x1b[32m░░░░░░░░\x1b[38;2;153;153;153m▏\x1b[22m \x1b[32m0%   \x1b[38;2;153;153;153m\x1b[2m0 / 1.0M tokens\x1b[m',
];
// Rows whose cells 1 and 2 are spaces with the given attributes: [name, sequence, expected color or null = see-through]
const PROBES: [string, string, string | null][] = [
  ['dim', '\x1b[2mD  D\x1b[22m', null],
  ['italic', '\x1b[3mI  I\x1b[23m', null],
  ['curly underline', '\x1b[4:3mU  U\x1b[4:0m', null],
  ['link', '\x1b]8;;https://example.com\x1b\\L  L\x1b]8;;\x1b\\', null],
  ['plain', 'P  P', null],
  ['red background', '\x1b[41mR  R\x1b[49m', 'red'],
  ['palette black background', '\x1b[40mK  K\x1b[49m', 'black'],
  ['true-color black background', '\x1b[48;2;0;0;0mT  T\x1b[49m', '#000000'],
  ['256-color 16 background', '\x1b[48;5;16mS  S\x1b[49m', '#000000'],
  ['inverse', '\x1b[7mV  V\x1b[27m', 'foreground'],
  ['dim on red', '\x1b[2;41mM  M\x1b[0m', 'red'],
];

async function ready(page: Page, w: World): Promise<number> {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  const i = await js<number>(page, 'tiles.indexOf(newTerm())');
  await expect.poll(() => js<boolean>(page, `!!tiles[${i}].gpu`), { timeout: 10_000 }).toBe(true);
  // the shell's first prompt is out before the test writes over the screen
  await expect
    .poll(() => js<string>(page, `(b=>{let s='';for(let y=0;y<b.length;y++)s+=b.getLine(y).translateToString(true);return s;})(tiles[${i}].term.buffer.active)`), { timeout: 20_000 })
    .toMatch(w === 'app' ? /PS .+>|\$|>/ : /\S/);
  await page.waitForTimeout(500);
  return i;
}

/** Writes text into the terminal (not through the shell) and resolves once xterm has parsed it. */
const write = (page: Page, i: number, s: string) => js(page, `new Promise(r=>tiles[${i}].term.write(${JSON.stringify(s)},r))`);

/** Draws the screen now and reads the WebGL canvas in each [col,row] cell (at its middle, or at [fx,fy] of it), as [r,g,b,a]. */
const pixels = (page: Page, i: number, cells: number[][]) =>
  js<number[][]>(
    page,
    `(t=>{const R=t.gpu._renderer,g=R._gl,c=R.dimensions.device.cell;R.renderRows(0,t.term.rows-1);const H=g.drawingBufferHeight,b=new Uint8Array(4);
      return ${JSON.stringify(cells)}.map(([x,y,fx=.5,fy=.5])=>{g.readPixels(Math.floor((x+fx)*c.width),H-1-Math.floor((y+fy)*c.height),1,1,g.RGBA,g.UNSIGNED_BYTE,b);return [...b];});})(tiles[${i}])`,
  );

const hex = (rgb: number[]) => '#' + rgb.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

bodies.push(['default-background cells with dim, italic, link or curly underline are see-through; set colors stay', async (page, errors, w, info) => {
  const i = await ready(page, w);
  // the theme: a transparent background, the colors the expected boxes use
  const theme = await js<Record<string, string>>(page, 'TERM_THEME');
  expect(theme.background).toBe('rgba(0,0,0,0)');
  const want: Record<string, string> = { red: theme.red, black: theme.black, foreground: theme.foreground, '#000000': '#000000' };

  await write(page, i, '\x1b[?25l\x1b[2J\x1b[H' + [...CLAUDE, ...PROBES.map((p) => p[1])].join('\r\n'));
  const top = CLAUDE.length;

  // the buffer: these cells really have the default background and carry the flags
  const cells = await js<{ def: boolean; dim: boolean; italic: boolean }[]>(
    page,
    `(t=>{const b=t.term.buffer.active,c=b.getNullCell();return [1,2,3].map(y=>{const k=b.getLine(b.viewportY+${top}+y-1).getCell(1,c);return{def:k.isBgDefault(),dim:!!k.isDim(),italic:!!k.isItalic()};});})(tiles[${i}])`,
  );
  expect(cells).toEqual([{ def: true, dim: true, italic: false }, { def: true, dim: false, italic: true }, { def: true, dim: false, italic: false }]);
  const placeholder = await js<{ def: boolean; dim: boolean }>(page, `(t=>{const b=t.term.buffer.active,k=b.getLine(b.viewportY+1).getCell(6,b.getNullCell());return{def:k.isBgDefault(),dim:!!k.isDim()};})(tiles[${i}])`);
  expect(placeholder).toEqual({ def: true, dim: true });

  // what is drawn: the space cells inside each probe, and Claude's lines between their words
  const probeCells = PROBES.flatMap((_, k) => [[1, top + k], [2, top + k]]);
  // Claude's lines: every dim space (in "Try ...", in the status row), and the empty top-left corner of the "/" of /rc
  const dimSpaces = await js<number[][]>(
    page,
    `(t=>{const b=t.term.buffer.active,c=b.getNullCell(),out=[];for(let y=0;y<${top};y++){const l=b.getLine(b.viewportY+y);for(let x=0;x<t.term.cols;x++){const k=l.getCell(x,c);if(k&&k.getChars()===' '&&k.isDim()&&k.isBgDefault())out.push([x,y]);}}return out;})(tiles[${i}])`,
  );
  expect(dimSpaces.length, 'dim spaces in the placeholder and the status row').toBeGreaterThanOrEqual(4);
  const slash = await js<number>(page, `tiles[${i}].term.buffer.active.getLine(tiles[${i}].term.buffer.active.viewportY+2).translateToString().indexOf('/rc')`);
  expect(slash).toBeGreaterThan(0);
  const claudeCells = [...dimSpaces, [slash, 2, 0.15, 0.15]];
  const px = await pixels(page, i, [...probeCells, ...claudeCells]);
  PROBES.forEach(([name, , color], k) => {
    for (const p of [px[2 * k], px[2 * k + 1]]) {
      if (color == null) expect(p[3], `${name}: see-through ${JSON.stringify(p)}`).toBe(0);
      else {
        expect(p[3], `${name}: opaque`).toBe(255);
        expect(hex(p).toLowerCase(), name).toBe(want[color].toLowerCase());
      }
    }
  });
  for (const [k, p] of px.slice(probeCells.length).entries()) expect(p[3], `Claude cell ${JSON.stringify(claudeCells[k])}: ${JSON.stringify(p)}`).toBe(0);

  // a look at it, the webview only
  await page.locator('section.tile').nth(i).screenshot({ path: info.outputPath(`terminal-colors-${w}.png`) });
  expect(errors).toEqual([]);
}]);

test.describe('terminal colors on the GPU renderer (app)', { tag: ['@app', '@terminal'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }, info) => body(app.page, app.consoleErrors, 'app', info));
});

test.describe('terminal colors on the GPU renderer (demo)', { tag: ['@demo', '@terminal'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }, info) => body(preview.page, preview.consoleErrors, 'demo', info));
});
