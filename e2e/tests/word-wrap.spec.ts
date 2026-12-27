import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Word wrap in file windows (the Edit view of a peek or a file window): long lines wrap to the window's width, on by
 * default; a button in the file's bar (and Alt+Z) turns it off and on for every file at once, and the choice is kept.
 * The three text layers (the textarea, the coloured text, the search marks) wrap alike, and each line keeps its number
 * beside its first row (.ed-rows: a block per line). Views with a layout of their own (tables, the Markdown preview,
 * pictures, documents) have no button. Both worlds.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, dir: string) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const q = (s: string) => JSON.stringify(s);
/** Two frames of the page. A key is handled where it is pressed, at once, so after them a key that did nothing has done nothing. */
const frames = (page: Page) => js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
const bodies: [string, Body][] = [];

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** Closes every peek and file window and turns wrap back on, so a test starts clean. */
async function clean(page: Page) {
  await js(page, "(()=>{closePeek(true);for(const t of tiles.filter(t=>t.kind==='file'))closeTile(t);setWrap(true);return 1})()");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='file').length+document.querySelectorAll('.peek').length")).toBe(0);
}
const LONG = 'const message = "' + 'lorem ipsum dolor sit amet '.repeat(30) + '";';
const TEXT = ['// one', LONG, '\treturn 1; // a tab', '', LONG.replace(/lorem/g, 'x'.repeat(40)), 'end', ''].join('\n');
/** Writes a file through Nova's own file system (the sandbox in the app, the sample files in the demo). */
const write = (page: Page, p: string, text: string) => js(page, `FS.write(${q(p)},${q(text)}).then(()=>1)`);
/** Opens p as a file window of the given size and waits for its editor; the window's expression. */
async function open(page: Page, p: string, w = 760, h = 520) {
  const t = `tiles.find(t=>t.kind==='file'&&t.path===${q(p)})`;
  await js(page, `(()=>{const t=openFileTile(${q(p)});t.w=${w};t.h=${h};t.el.style.width='${w}px';t.el.style.height='${h}px';return 1})()`);
  await expect.poll(() => js<boolean>(page, `!!${t}?.view.el.querySelector('.ed textarea')`), { timeout: 15_000 }).toBe(true);
  return t;
}
/** The editor's layers: whether it wraps, each layer's scroll height, how far the text overflows sideways, the lines' rows. */
const layers = (page: Page, t: string) =>
  js<{ wrap: boolean; heights: number[]; over: number; rows: number[]; gutter: number; attr: string }>(
    page,
    `(()=>{const ed=${t}.view.el.querySelector('.ed'),ta=ed.querySelector('textarea'),lh=parseFloat(getComputedStyle(ta).lineHeight);
      return {wrap:ed.classList.contains('wrap'),heights:[ta.scrollHeight,ed.querySelector('.ed-hl').scrollHeight,ed.querySelector('.ed-rows').scrollHeight],
        over:ta.scrollWidth-ta.clientWidth,rows:[...ed.querySelectorAll('.ed-rows>div')].map(d=>Math.round(d.offsetHeight/lh)),
        gutter:ed.querySelector('.gut').textContent.split('\\n').filter(Boolean).length,attr:ta.wrap};})()`,
  );

bodies.push(['long lines wrap by default; the layers wrap alike and every line keeps its number', async (page, errors, _w, dir) => {
  await ready(page);
  await clean(page);
  const p = path.join(dir, 'wrap-a.ts').split(path.sep).join(await js<string>(page, 'FS.sep'));
  await write(page, p, TEXT);
  const t = await open(page, p);
  const on = await layers(page, t);
  expect(on.wrap).toBe(true);
  expect(on.attr).toBe('soft');
  expect(on.over).toBe(0);
  // one block per line; the long lines take several rows, the short and the empty ones exactly one
  expect(on.rows.length).toBe(7);
  expect(on.rows[1]).toBeGreaterThan(2);
  expect(on.rows[4]).toBeGreaterThan(2);
  expect([on.rows[0], on.rows[2], on.rows[3], on.rows[5], on.rows[6]]).toEqual([1, 1, 1, 1, 1]);
  // the textarea, the coloured text and the numbered rows are the same height: the caret sits on the text
  expect(on.heights[1]).toBe(on.heights[0]);
  expect(on.heights[2]).toBe(on.heights[0]);
  // an empty line is as tall as a line of text, to the fraction of a pixel: a small difference adds up over a file
  // with many empty lines, and the numbers would move off their lines
  const tall = await js<number[]>(page, `[...${t}.view.el.querySelectorAll('.ed-rows>div')].map(d=>d.getBoundingClientRect().height)`);
  expect([tall[3], tall[6]]).toEqual([tall[0], tall[0]]);
  // the number sits in the gutter, beside the first row of its line
  const num = await js<{ content: string; left: number; top: number; rowTop: number; gut: number }>(
    page,
    `(()=>{const ed=${t}.view.el.querySelector('.ed'),r=ed.querySelectorAll('.ed-rows>div')[4],b=getComputedStyle(r,'::before');
      return {content:b.content,left:parseFloat(b.left),top:parseFloat(b.top),rowTop:r.getBoundingClientRect().top,gut:ed.querySelector('.gut').getBoundingClientRect().width};})()`,
  );
  expect(num.content).toContain('counter(ln)');
  expect(num.top).toBe(0);
  expect(num.left).toBeLessThan(0);
  expect(num.gut).toBe(44);
  // a narrower window: more rows, still alike (laid out by the browser, nothing measured in script)
  await js(page, `(()=>{const t=${t};t.w=420;t.el.style.width='420px';return 1})()`);
  await expect.poll(async () => (await layers(page, t)).rows[1]).toBeGreaterThan(on.rows[1]);
  const narrow = await layers(page, t);
  expect(narrow.over).toBe(0);
  expect(narrow.heights[1]).toBe(narrow.heights[0]);
  expect(narrow.heights[2]).toBe(narrow.heights[0]);
  // typing keeps them alike: a new line gets its own block
  await js(page, `(()=>{const ta=${t}.view.el.querySelector('textarea');ta.focus();ta.setSelectionRange(6,6);ta.setRangeText('\\nlet added = 1;',6,6,'end');ta.dispatchEvent(new Event('input'));return 1})()`);
  await expect.poll(async () => (await layers(page, t)).rows.length).toBe(8);
  const typed = await layers(page, t);
  expect(typed.heights[2]).toBe(typed.heights[0]);
  expect(typed.heights[1]).toBe(typed.heights[0]);
  await js(page, `(()=>{const v=${t}.view;v.draft=null;v.dirty=false;closeTile(${t});return 1})()`);
  expect(errors).toEqual([]);
}]);

bodies.push(['the button turns wrap off and on for every open file, keeps the place and the selection, and is remembered', async (page, errors, _w, dir) => {
  await ready(page);
  await clean(page);
  const sep = await js<string>(page, 'FS.sep');
  const a = path.join(dir, 'wrap-b.ts').split(path.sep).join(sep);
  const b = path.join(dir, 'wrap-c.ts').split(path.sep).join(sep);
  const many = Array.from({ length: 400 }, (_, i) => (i % 5 === 0 ? LONG : `let v${i} = ${i};`)).join('\n');
  await write(page, a, many);
  await write(page, b, TEXT);
  const ta = await open(page, a);
  const tb = await open(page, b, 520, 360);
  const btn = page.locator('section.tile .fv-wrap button');
  const btnOf = (name: string) => page.locator(`section.tile[aria-label="${name}"] .fv-wrap button`);
  await expect(btn).toHaveCount(2);
  await expect(btn.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(btn.first()).toHaveAttribute('data-tip', 'Word wrap (Alt+Z)');
  await expect(btn.first()).toHaveAttribute('aria-label', 'Word wrap');
  await expect(btn.first()).toHaveAttribute('aria-keyshortcuts', 'Alt+Z');
  // the same look as its neighbours: an icon button in a group, like the Inspector's
  expect(await js<string>(page, `${ta}.view.el.querySelector('.fv-wrap').className+'|'+${ta}.view.el.querySelector('.fv-wrap button').className`)).toBe('tg fv-wrap|ib');
  // line 201 at the top, a selection in the text
  await js(page, `(()=>{const ed=${ta}.view.el.querySelector('.ed'),x=ed.querySelector('textarea');x.focus();x.setSelectionRange(40,60);x.scrollTop=ed.querySelectorAll('.ed-rows>div')[200].offsetTop-10;return 1})()`);
  // the second window lies over the first one's bar: the first comes to the front for its click
  await js(page, `(()=>{bringToFront(${ta});return 1})()`);
  await btnOf('wrap-b.ts').click();
  // both windows follow
  await expect.poll(async () => [(await layers(page, ta)).wrap, (await layers(page, tb)).wrap]).toEqual([false, false]);
  await expect(btn.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(btn.last()).toHaveAttribute('aria-pressed', 'false');
  const off = await layers(page, ta);
  expect(off.attr).toBe('off');
  expect(off.over).toBeGreaterThan(0);
  expect(off.rows.length).toBe(0);
  expect(off.gutter).toBe(400);
  // the line that was at the top is still there, and the selection is as it was
  const top = () => js<number>(page, `(()=>{const x=${ta}.view.el.querySelector('textarea');return Math.floor((x.scrollTop+1)/parseFloat(getComputedStyle(x).lineHeight))+1})()`);
  expect(await top()).toBe(201);
  expect(await js<number[]>(page, `(x=>[x.selectionStart,x.selectionEnd])(${ta}.view.el.querySelector('textarea'))`)).toEqual([40, 60]);
  expect(await js<{ on: boolean }>(page, "store.get('canvas-terminal-wrap')")).toEqual({ on: false });
  // a file opened now starts unwrapped, and a peek too
  await js(page, `(()=>{closeTile(${tb});return 1})()`);
  // a closing window is still a window until its fade ends: the file is opened again once it is gone
  await expect.poll(() => js<boolean>(page, `!${tb}`)).toBe(true);
  const tb2 = await open(page, b, 520, 360);
  expect((await layers(page, tb2)).wrap).toBe(false);
  // on again, from the other window's button (the new window is in front): the same line stays at the top
  await btnOf('wrap-c.ts').click();
  await expect.poll(async () => [(await layers(page, ta)).wrap, (await layers(page, tb2)).wrap]).toEqual([true, true]);
  const topWrapped = await js<number>(
    page,
    `(()=>{const ed=${ta}.view.el.querySelector('.ed'),x=ed.querySelector('textarea'),c=ed.querySelectorAll('.ed-rows>div');let n=0;for(let i=0;i<c.length;i++){if(c[i].offsetTop<=x.scrollTop+11)n=i+1;else break;}return n})()`,
  );
  expect(topWrapped).toBe(201);
  expect(await js<{ on: boolean }>(page, "store.get('canvas-terminal-wrap')")).toEqual({ on: true });
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Alt+Z toggles wrap in a file window and a peek, never from a terminal or a view without an editor', async (page, errors, _w, dir) => {
  await ready(page);
  await clean(page);
  const sep = await js<string>(page, 'FS.sep');
  const p = path.join(dir, 'wrap-d.ts').split(path.sep).join(sep);
  const md = path.join(dir, 'wrap-e.md').split(path.sep).join(sep);
  const csv = path.join(dir, 'wrap-f.csv').split(path.sep).join(sep);
  await write(page, p, TEXT);
  await write(page, md, '# Title\n\n' + 'A long paragraph of prose. '.repeat(40) + '\n');
  await write(page, csv, 'a,b,c\n1,2,3\n');
  const t = await open(page, p);
  const on = () => js<boolean>(page, 'WRAP.on');
  // the focus in the editor
  await js(page, `${t}.view.el.querySelector('textarea').focus()`);
  await page.keyboard.press('Alt+KeyZ');
  await expect.poll(on).toBe(false);
  expect((await layers(page, t)).wrap).toBe(false);
  // the window itself has the focus (the window keys give it that)
  await js(page, `${t}.view.el.focus()`);
  await page.keyboard.press('Alt+KeyZ');
  await expect.poll(on).toBe(true);
  expect((await layers(page, t)).wrap).toBe(true);
  // a terminal has the keys: Alt+Z is readline's, nothing changes
  await js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
  await page.keyboard.press('Alt+KeyZ');
  await frames(page);
  expect(await on()).toBe(true);
  // a peek on its Edit tab takes it; on its Markdown preview it does nothing, and there is no button
  await js(page, 'document.activeElement?.blur()');
  await js(page, `openPeek(${q(md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await js(page, "peek.v.show('Preview')");
  await expect(page.locator('.peek .fv-wrap')).toHaveCount(0);
  await page.keyboard.press('Alt+KeyZ');
  await frames(page);
  expect(await on()).toBe(true);
  await js(page, "peek.v.show('Edit')");
  await expect(page.locator('.peek .fv-wrap button')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Alt+KeyZ');
  await expect.poll(on).toBe(false);
  await expect(page.locator('.peek .fv-wrap button')).toHaveAttribute('aria-pressed', 'false');
  // the window behind followed
  expect((await layers(page, t)).wrap).toBe(false);
  await js(page, 'closePeek(true)');
  // a table has no button, and its Edit tab does
  await js(page, `openPeek(${q(csv)})`);
  await expect.poll(() => js<string>(page, 'peek?.v.tab||""')).toBe('Preview');
  await expect(page.locator('.peek .fv-wrap')).toHaveCount(0);
  await js(page, "peek.v.show('Edit')");
  await expect(page.locator('.peek .fv-wrap')).toHaveCount(1);
  await js(page, 'closePeek(true)');
  // listed, reserved, named for Nova AI and run by nova_action
  expect(await js<string>(page, "keyText(hkItem('file.wrap').k)")).toBe('Alt+Z');
  expect(await js<string>(page, "hkCheck('win.new','Alt+KeyZ').err||''")).toContain('is taken');
  expect(await js<boolean>(page, "typeof HK_RUN['file.wrap']==='function'&&!!NOVA_LABEL['file.wrap']&&!!NOVA_NOW['file.wrap']")).toBe(true);
  await js(page, `(()=>{bringToFront(${t});return 1})()`);
  await js(page, "HK_RUN['file.wrap']()");
  await expect.poll(on).toBe(true);
  expect(await js<string>(page, "NOVA_NOW['file.wrap']()")).toBe('Word wrap is on.');
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['go to a line and the search marks follow wrapped lines; a 5,000-line file stays quick', async (page, errors, _w, dir) => {
  test.setTimeout(90_000);
  await ready(page);
  await clean(page);
  const p = path.join(dir, 'wrap-g.ts').split(path.sep).join(await js<string>(page, 'FS.sep'));
  const big = Array.from({ length: 5000 }, (_, i) => (i % 7 === 0 ? LONG : `  let v${i} = ${i}; // line ${i + 1}`)).join('\n');
  await write(page, p, big);
  const t = await open(page, p, 700, 520);
  await expect.poll(async () => (await layers(page, t)).rows.length, { timeout: 20_000 }).toBe(5000);
  const first = await layers(page, t);
  expect(first.heights[1]).toBe(first.heights[0]);
  expect(first.heights[2]).toBe(first.heights[0]);
  // a search match on line 3000: the band covers that line's block, wherever the wrapped lines above put it
  await js(page, `${t}.view.goto(3000,{lines:[[3000,[[6,11]]]]})`);
  const band = await js<{ hidden: boolean; top: number; rowTop: number; h: number; rowH: number; inView: boolean; marks: number; sync: number[] }>(
    page,
    `(()=>{const ed=${t}.view.el.querySelector('.ed'),b=ed.querySelector('.ed-cur'),r=ed.querySelectorAll('.ed-rows>div')[2999],x=ed.querySelector('textarea'),br=b.getBoundingClientRect(),rr=r.getBoundingClientRect(),xr=x.getBoundingClientRect();
      return {hidden:b.hidden,top:Math.round(br.top),rowTop:Math.round(rr.top),h:Math.round(br.height),rowH:Math.round(rr.height),inView:rr.top>=xr.top&&rr.bottom<=xr.bottom,
        marks:ed.querySelectorAll('.ed-find mark').length,sync:[x.scrollTop,ed.querySelector('.ed-hl').scrollTop,ed.querySelector('.ed-rows').scrollTop,ed.querySelector('.ed-find').scrollTop]};})()`,
  );
  expect(band.hidden).toBe(false);
  expect(Math.abs(band.top - band.rowTop)).toBeLessThanOrEqual(1);
  expect(band.h).toBe(band.rowH);
  expect(band.inView).toBe(true);
  expect(band.marks).toBe(1);
  expect(new Set(band.sync).size).toBe(1);
  // a scroll only asks for a frame: after it the layers stand where the text does and the band is on its line again
  await js(page, `void(${t}.view.el.querySelector('textarea').scrollTop+=57)`);
  await frames(page);
  const after = await js<{ sync: number[]; off: number }>(
    page,
    `(()=>{const ed=${t}.view.el.querySelector('.ed'),x=ed.querySelector('textarea'),b=ed.querySelector('.ed-cur').getBoundingClientRect(),r=ed.querySelectorAll('.ed-rows>div')[2999].getBoundingClientRect();
      return {sync:[x.scrollTop,ed.querySelector('.ed-hl').scrollTop,ed.querySelector('.ed-rows').scrollTop,ed.querySelector('.ed-find').scrollTop],off:Math.abs(b.top-r.top)};})()`,
  );
  expect(new Set(after.sync).size).toBe(1);
  expect(after.off).toBeLessThanOrEqual(1);
  // a wrapped line (2997 is a long one): its band is as tall as its rows
  await js(page, `${t}.view.goto(2997)`);
  const tall = await js<{ h: number; rowH: number; lh: number }>(
    page,
    `(()=>{const ed=${t}.view.el.querySelector('.ed');return {h:ed.querySelector('.ed-cur').offsetHeight,rowH:ed.querySelectorAll('.ed-rows>div')[2996].offsetHeight,lh:parseFloat(getComputedStyle(ed.querySelector('textarea')).lineHeight)};})()`,
  );
  expect(tall.h).toBe(tall.rowH);
  expect(tall.rowH).toBeGreaterThan(tall.lh * 1.5);
  // select all and paste a text that keeps the first and the last line: the changed lines leave in one step
  const paste = await js<{ ms: number; ok: boolean; n: number }>(
    page,
    `(()=>{const v=${t}.view,ed=v.el.querySelector('.ed'),x=ed.querySelector('textarea'),L=x.value.split('\\n'),N=L.map((l,i)=>i&&i<L.length-1?'pasted '+i:l);
      const t0=performance.now();x.setRangeText(N.join('\\n'),0,x.value.length,'end');v.repaint();const ms=performance.now()-t0,c=ed.querySelectorAll('.ed-rows>div');
      return {ms,n:c.length,ok:c.length===N.length&&c[0].textContent===N[0]&&c[1].textContent===N[1]&&c[2500].textContent===N[2500]&&c[N.length-1].textContent===N[N.length-1]};})()`,
  );
  expect(paste.ok).toBe(true);
  expect(paste.n).toBe(5000);
  // generous: about 15 ms here; removing the lines one by one took several times as long, and seconds on a longer file
  expect(paste.ms).toBeLessThan(400);
  // typing in it changes one block, not all 5,000 (well inside a budget no slow machine misses)
  const cost = await js<{ ms: number; kept: boolean; rows: number }>(
    page,
    `(()=>{const v=${t}.view,ed=v.el.querySelector('.ed'),x=ed.querySelector('textarea'),rows=ed.querySelector('.ed-rows'),keep=rows.children[4000];
      const t0=performance.now();x.setRangeText('X',100,100,'end');v.repaint();void rows.scrollHeight;void x.scrollHeight;
      return {ms:performance.now()-t0,kept:rows.children[4000]===keep,rows:rows.children.length};})()`,
  );
  expect(cost.kept).toBe(true);
  expect(cost.rows).toBe(5000);
  expect(cost.ms).toBeLessThan(3000);
  // off and on again over the whole file
  const flip = await js<number>(page, `(()=>{const t0=performance.now();setWrap(false);setWrap(true);void ${t}.view.el.querySelector('.ed-rows').scrollHeight;return performance.now()-t0})()`);
  expect(flip).toBeLessThan(5000);
  const again = await layers(page, t);
  expect(again.rows.length).toBe(5000);
  expect(again.heights[2]).toBe(again.heights[0]);
  await js(page, `(()=>{const v=${t}.view;v.draft=null;v.dirty=false;closeTile(${t});return 1})()`);
  await clean(page);
  expect(errors).toEqual([]);
}]);

test.describe('word wrap in file windows (app)', { tag: ['@app', '@files', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies)
    test(name, async ({ app, sandbox }) => {
      await body(app.page, app.consoleErrors, 'app', path.join(sandbox, 'notes'));
    });
});
test.describe('word wrap in file windows (demo)', { tag: ['@demo', '@files', '@hotkeys'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) => {
      const page = preview.page;
      await body(page, preview.consoleErrors, 'demo', await js<string>(page, "dfull('nebula-app')+'/src'"));
    });
});
