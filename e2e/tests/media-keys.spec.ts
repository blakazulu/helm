import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { mediaFiles } from '../fixtures/media';

/**
 * Media keys while a video or audio preview is in front: Space, K, comma, period, L and M reach the preview in
 * front (the open peek, else the topmost file window that is really seen) with the focus on the page or on its
 * window's title bar. Never from a terminal, a field, a button or the sidebar tree, and never when the video is
 * covered, minimized or folded (Review Focus 5). Both worlds, keys pressed with page.keyboard.press.
 * Demo: nebula-app/docs (narration.wav, title-card.webm); app: notes/clips (tiny.webm, tone.wav).
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'closePrefs(true);closeMenu(true);true');
  await js(page, `closePeek(true);tiles.filter(t=>t.kind==='file'||t.kind==='term').forEach(t=>closeTile(t,true));true`);
}
async function files(page: Page, w: World, sandbox: string) {
  if (w === 'demo') {
    const dir = await js<string>(page, `dfull('nebula-app/docs')`);
    return { a: `${dir}/title-card.webm`, b: `${dir}/narration.wav`, cwd: dir as string | undefined };
  }
  const all = mediaFiles(), dir = path.join(sandbox, 'notes', 'clips');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'tiny.webm'), all['tiny.webm']);
  fs.writeFileSync(path.join(dir, 'tone.wav'), all['tone.wav']);
  return { a: path.join(dir, 'tiny.webm'), b: path.join(dir, 'tone.wav'), cwd: dir };
}
/** A media file window at a fixed place, in front and muted; its tile is kept as window.__mv<name>. */
async function winOn(page: Page, file: string, name: string, x: number, y: number) {
  await js(page, `(()=>{const t=openFileTile(${JSON.stringify(file)});t.x=${x};t.y=${y};t.w=560;t.h=380;t.el.style.width='560px';t.el.style.height='380px';place(t);bringToFront(t);window.__mv${name}=t;return true})()`);
  await expect.poll(() => js<boolean>(page, `!!fvMedia(window.__mv${name}.view)`), { timeout: 20_000 }).toBe(true);
  await js(page, `fvMedia(window.__mv${name}.view).p.p.setMuted(true);true`);
}
const playing = (page: Page, name: string) => js<boolean>(page, `fvMedia(window.__mv${name}.view).p.p.playing`);
const blur = (page: Page) => js(page, `document.activeElement?.blur?.();true`);
const term = (page: Page, cwd: string | undefined, x: number, y: number) =>
  js(page, `(createTerm({${cwd ? `cwd:${JSON.stringify(cwd)},` : ''}x:${x},y:${y},w:560,h:300}),true)`);

bodies.push(['Space plays with the focus on the body', async (page, errors, w, sandbox) => {
  await ready(page);
  const f = await files(page, w, sandbox);
  await winOn(page, f.a, 'A', 40, 30);
  await blur(page);
  await page.keyboard.press('Space');
  await expect.poll(() => playing(page, 'A')).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(() => playing(page, 'A')).toBe(false);
  // the other keys: loop and sound
  await page.keyboard.press('KeyL');
  expect(await js(page, `fvMedia(window.__mvA.view).p.p.loop`)).toBe(true);
  await page.keyboard.press('KeyM');
  expect(await js(page, `fvMedia(window.__mvA.view).p.p.muted`)).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(["Space plays with the focus on the window's title bar", async (page, errors, w, sandbox) => {
  await ready(page);
  const f = await files(page, w, sandbox);
  await winOn(page, f.a, 'A', 40, 30);
  await js(page, `(()=>{const b=window.__mvA.el.querySelector('.bar');b.tabIndex=-1;b.focus();return document.activeElement===b})()`);
  await page.keyboard.press('KeyK');
  await expect.poll(() => playing(page, 'A')).toBe(true);
  await page.keyboard.press('KeyK');
  await expect.poll(() => playing(page, 'A')).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['never from a terminal, a field, the sidebar or a button', async (page, errors, w, sandbox) => {
  await ready(page);
  const f = await files(page, w, sandbox);
  await winOn(page, f.a, 'A', 40, 30);
  // a probe: was the key taken (default prevented) by the time it reached the window?
  await js(page, `window.__taken=[];addEventListener('keydown',e=>window.__taken.push(e.defaultPrevented));true`);
  // a terminal elsewhere on the board has the focus (the new one: the ones ready() closed may still be fading out)
  await term(page, f.cwd, 40, 440);
  await js(page, `(()=>{const t=tiles.filter(x=>x.kind==='term'&&hkLive(x)).at(-1);t.term?.focus?.();return true})()`);
  await expect.poll(() => js<boolean>(page, `!!document.activeElement?.closest('.xterm')`)).toBe(true);
  await page.keyboard.press('Space');
  expect(await playing(page, 'A')).toBe(false);
  expect(await js(page, `window.__taken.at(-1)`)).toBe(false);
  // a field: it gets the space
  await js(page, `(()=>{const i=document.createElement('input');i.id='mk-field';document.body.appendChild(i);i.focus();return true})()`);
  await page.keyboard.press('Space');
  expect(await js(page, `document.getElementById('mk-field').value`)).toBe(' ');
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `document.getElementById('mk-field').remove();true`);
  // a button: pressed, not the video
  await js(page, `(()=>{const b=document.createElement('button');b.id='mk-btn';b.onclick=()=>{window.__btn=(window.__btn||0)+1};document.body.appendChild(b);b.focus();return true})()`);
  await page.keyboard.press('Space');
  expect(await js(page, `window.__btn`)).toBe(1);
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `document.getElementById('mk-btn').remove();true`);
  // the sidebar's list (the Fleet Deck's cards)
  await page.locator('#deck-list').focus();
  await page.keyboard.press('KeyK');
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `document.activeElement?.blur?.();true`);
  expect(errors).toEqual([]);
}]);

bodies.push(['never when the video is not in front', async (page, errors, w, sandbox) => {
  await ready(page);
  const f = await files(page, w, sandbox);
  await winOn(page, f.a, 'A', 40, 30);
  // a terminal window over the video's center
  await term(page, f.cwd, 40, 30);
  await js(page, `(()=>{const t=tiles.filter(x=>x.kind==='term').at(-1);t.w=560;t.h=380;t.el.style.width='560px';t.el.style.height='380px';place(t);bringToFront(t);window.__mvT=t;return true})()`);
  await blur(page);
  expect(await js(page, `mediaShown(window.__mvA.view)`)).toBe(false);
  await page.keyboard.press('Space');
  expect(await playing(page, 'A')).toBe(false);
  // moved away again, it is in front
  await js(page, `(()=>{closeTile(window.__mvT,true);bringToFront(window.__mvA);return true})()`);
  await expect.poll(() => js(page, `mediaShown(window.__mvA.view)`)).toBe(true);
  // minimized and folded the same
  await js(page, `window.__mvA.el.classList.add('min');true`);
  expect(await js(page, `mediaShown(window.__mvA.view)`)).toBe(false);
  await page.keyboard.press('Space');
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `window.__mvA.el.classList.remove('min');window.__mvA.mz=true;true`);
  expect(await js(page, `mediaShown(window.__mvA.view)`)).toBe(false);
  await page.keyboard.press('Space');
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `window.__mvA.mz=false;true`);
  expect(errors).toEqual([]);
}]);

bodies.push(["the peek's video comes first", async (page, errors, w, sandbox) => {
  await ready(page);
  const f = await files(page, w, sandbox);
  await winOn(page, f.a, 'A', 40, 30);
  await js(page, `openPeek(${JSON.stringify(f.b)}).then(()=>true)`);
  await expect.poll(() => js<boolean>(page, `!!(peek&&fvMedia(peek.v))`), { timeout: 20_000 }).toBe(true);
  await js(page, `fvMedia(peek.v).p.p.setMuted(true);true`);
  await blur(page);
  await page.keyboard.press('KeyK');
  await expect.poll(() => js<boolean>(page, `fvMedia(peek.v).p.p.playing`)).toBe(true);
  expect(await playing(page, 'A')).toBe(false);
  await js(page, `closePeek(true);true`);
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings shows the new rule', async (page, errors) => {
  await ready(page);
  await js(page, `(openPrefs('keys'),true)`);
  const row = page.locator('.prefs .pf-keys, .prefs').getByText('While a video or audio preview is in front').first();
  await expect(row).toBeVisible();
  const text = await js<string>(page, `KEYS.flatMap(g=>g.items).filter(i=>['file.play','file.frame','file.loop','file.mute'].includes(i.id)).map(i=>i.s).join('|')`);
  expect(text.split('|').every((s) => s.startsWith('While a video or audio preview is in front'))).toBe(true);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

test.describe('Media keys (app)', { tag: ['@app', '@media', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app', app.sandbox));
});

test.describe('Media keys (demo)', { tag: ['@demo', '@media', '@hotkeys'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo', ''));
});
