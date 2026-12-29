import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { bigWav, MEDIA_NAMES, mediaFiles, type MediaName } from '../fixtures/media';

/**
 * Image, video and audio previews (mockups/round8-media-scroll.html, variant 1 "Quiet"): the picture fills the
 * view, controls float in a capsule, the Inspector holds the facts. Images: zoom, pan with rubber-banded edges,
 * fit and actual size, backdrops; SVG only ever as an <img> (its script never runs); GIF frames; ICO sizes; WebP.
 * Video and audio: play, pause, seek, speed, loop, volume, frame steps, the waveform. In the app, media streams
 * from novamedia://<token> in ranges (a 200 MB file plays and seeks without the app's memory growing), and the
 * scheme refuses anything but a live token. Both worlds run the same checks on the same files; no console errors.
 */

type World = { page: Page; errors: string[]; files: Record<MediaName, string>; app?: boolean };
const g = (page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr);
const pv = (page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval('peek').v.pv && (globalThis as any).eval(`(pv=>${e})(peek.v.pv)`), expr);

async function open(w: World, file: string) {
  await w.page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await expect(w.page.locator('.peek')).toHaveCount(0);
  await w.page.evaluate((p) => (globalThis as any).eval('openPeek')(p), file);
  const peek = w.page.locator('.peek');
  await expect(peek.locator('.split .main > :not(.msg):not(.mm):not(.qsb)')).toBeVisible({ timeout: 30_000 });
  return peek;
}
const kv = (peek: Locator) => peek.locator('.insp-in .kv');
/** the capsule fades while idle: a pointer move over the view brings it back before a click */
async function capClick(peek: Locator, label: string | RegExp) {
  await peek.locator('.cview').first().hover({ position: { x: 30, y: 30 } });
  await peek.locator('.cap').getByRole('button', { name: label }).click();
}
function clean(w: World) {
  expect(w.errors).toEqual([]);
}

/** The demo has no such files: they go into its sample file system (binary ones as bytes, the SVG as text). */
async function demoFiles(page: Page): Promise<Record<MediaName, string>> {
  const all = mediaFiles();
  const files = Object.fromEntries(MEDIA_NAMES.map((n) => [n, n.endsWith('.svg') ? { text: all[n].toString('utf8') } : { bytes: [...all[n]] }]));
  return page.evaluate((files) => {
    const g = globalThis as any;
    const FILES = g.eval('FILES'), ORIG = g.eval('ORIG'), BIN = g.eval('DEMO_BIN'), NP = g.eval('NP'), dfull = g.eval('dfull');
    const out: Record<string, string> = {};
    for (const [name, f] of Object.entries(files) as [string, any][]) {
      const rel = NP + 'e2e/' + name;
      if (f.text != null) FILES[rel] = f.text;
      else {
        FILES[rel] = '';
        const u = new Uint8Array(f.bytes);
        BIN[rel] = () => u;
      }
      ORIG[rel] = FILES[rel];
      out[name] = dfull(rel);
    }
    return out;
  }, files) as Promise<Record<MediaName, string>>;
}

/* ---------------- images ---------------- */

async function checkPng(w: World) {
  const { page } = w;
  const peek = await open(w, w.files['alpha.png']);
  await expect(peek.locator('.imv img')).toBeVisible();
  await expect(peek.locator('.fv-bar .seg button')).toHaveText(['Preview']);
  await expect(peek.locator('.fv-stat')).toHaveText(/^1200 x 800  ·  \d+ KB  ·  \d+%$/);
  await expect(kv(peek)).toContainText('Dimensions1200 x 800');
  await expect(kv(peek)).toContainText('TransparencyYes');
  await expect(kv(peek)).toContainText('RGBA, 8-bit');
  await expect(peek.locator('.navg img')).toBeVisible();
  // opens fitted (smaller than actual size)
  await expect.poll(() => pv(page, 'pv.mode')).toBe('fit');
  const fitZ = await pv(page, 'pv.z');
  expect(fitZ).toBeLessThan(1);
  // actual size from the capsule, then fit again
  await capClick(peek, 'Actual size');
  await expect.poll(() => pv(page, 'Math.round(pv.z*1000)')).toBe(1000);
  await expect(peek.locator('.cap .zl')).toHaveText('100%');
  await expect(peek.locator('.fv-stat')).toHaveText(/·  100%$/);
  await capClick(peek, 'Fit (F)');
  await expect.poll(() => pv(page, 'pv.mode')).toBe('fit');
  await expect.poll(() => pv(page, 'Math.abs(pv.z-pv.fitZ())<1e-3')).toBe(true);
  // the wheel zooms in at the pointer: the image point under it stays put
  const box = (await peek.locator('.imv').boundingBox())!;
  const px = box.x + box.width * 0.3, py = box.y + box.height * 0.4;
  const under = async () => pv(page, `(s=>[(${px - box.x}-s.x)/s.z,(${py - box.y}-s.y)/s.z])(pv.state())`);
  const before = await under();
  await page.mouse.move(px, py);
  await page.mouse.wheel(0, -240);
  await expect.poll(() => pv(page, 'pv.z')).toBeGreaterThan(fitZ * 1.3);
  const after = await under();
  expect(Math.abs(after[0] - before[0])).toBeLessThan(3);
  expect(Math.abs(after[1] - before[1])).toBeLessThan(3);
  // drag pans; pulled past the edge it rubber-bands, and springs back on release
  await capClick(peek, 'Actual size');
  await expect.poll(() => pv(page, 'Math.round(pv.z*1000)')).toBe(1000);
  const s0 = await pv(page, 'pv.state()');
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy - 30, { steps: 5 });
  const s1 = await pv(page, 'pv.state()');
  expect(Math.round(s1.x - s0.x)).toBe(-60);
  expect(Math.round(s1.y - s0.y)).toBe(-30);
  // far past the left edge (the image's left side is already at the view's left when x is 0)
  await page.mouse.move(cx + 900, cy - 30, { steps: 10 });
  const s2 = await pv(page, 'pv.state()');
  expect(s2.x).toBeGreaterThan(0);
  expect(s2.x).toBeLessThan(900 - 60 + s0.x);
  await page.mouse.up();
  await expect.poll(() => pv(page, 'Math.round(pv.state().x)'), { timeout: 5000 }).toBe(0);
  // backdrops
  for (const [label, cls] of [['Dark backdrop', 'bg-dark'], ['Light backdrop', 'bg-light'], ['Checkerboard backdrop', 'bg-checker']]) {
    await capClick(peek, label);
    await expect(peek.locator('.imv')).toHaveClass(new RegExp(cls));
    await expect(peek.locator('.cap').getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  }
  // keys on the picture: + zooms in, F fits
  await peek.locator('.imv').click();
  const z0 = await pv(page, 'pv.z');
  await page.keyboard.press('+');
  await expect.poll(() => pv(page, 'pv.z')).toBeGreaterThan(z0 * 1.2);
  await page.keyboard.press('f');
  await expect.poll(() => pv(page, 'pv.mode')).toBe('fit');
  await checkLog(w, 'png');
  clean(w);
}

async function checkSvg(w: World) {
  const { page } = w;
  await page.evaluate(() => delete (globalThis as any).__svgRan);
  const peek = await open(w, w.files['probe.svg']);
  await expect(peek.locator('.fv-bar .seg button')).toHaveText(['Preview', 'Edit']);
  const img = peek.locator('.imv img');
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
  // only ever an image: no SVG markup in Nova's page, the script and onload never ran
  await expect(peek.locator('.imv svg, .main svg:not(.cap svg)')).toHaveCount(0);
  expect(await page.locator('svg script').count()).toBe(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (globalThis as any).__svgRan)).toBeUndefined();
  // its size comes from the viewBox
  await expect(kv(peek)).toContainText('Dimensions300 x 200');
  await expect(kv(peek)).toContainText('KindSVG drawing');
  await expect(peek.locator('.insp-in .is-sum')).toContainText('its scripts and links never run');
  // the markup is one tab away
  await peek.locator('.fv-bar .seg button', { hasText: 'Edit' }).click();
  await expect(peek.locator('textarea')).toHaveValue(/<script>/);
  clean(w);
}

async function checkGifIcoWebp(w: World) {
  let peek = await open(w, w.files['band.gif']);
  await expect(kv(peek)).toContainText('Dimensions40 x 30');
  await expect(kv(peek)).toContainText('Frames3, 0.30 s per loop');
  peek = await open(w, w.files['two.ico']);
  // the largest size first; the other one from the Inspector (a bitmap entry, not a PNG)
  await expect(kv(peek)).toContainText('Dimensions32 x 32');
  const sizes = peek.locator('.ico-sizes .is-item');
  await expect(sizes.locator('.t')).toHaveText(['32 x 32', '16 x 16']);
  await expect(sizes.first()).toHaveAttribute('aria-current', 'true');
  await sizes.nth(1).click();
  await expect(kv(peek)).toContainText('Dimensions16 x 16');
  await expect(peek.locator('.ico-sizes .is-item').nth(1)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => peek.locator('.imv img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(16);
  peek = await open(w, w.files['alpha.webp']);
  await expect(kv(peek)).toContainText('Dimensions48 x 32');
  await expect(kv(peek)).toContainText('TransparencyYes');
  clean(w);
}

/* ---------------- audio and video ---------------- */

const media = (page: Page, expr: string) => pv(page, `(m=>${expr})(pv.p.el)`);

async function checkAudio(w: World) {
  const { page } = w;
  const peek = await open(w, w.files['tone.wav']);
  await expect(peek.locator('.audv .au-t b')).toHaveText('tone.wav');
  await expect(peek.locator('.fv-stat')).toHaveText(/^0:04  ·  WAV  ·  \d+ KB$/);
  // the waveform replaces the plain timeline once WebAudio has decoded it: loud first half, silent second
  await expect(peek.locator('.audv .wf canvas').first()).toBeVisible({ timeout: 15_000 });
  const halves = await pv(page, '(p=>{const n=p.length/2;let a=0,b=0;for(let i=0;i<p.length;i++){if(i<n-8)a=Math.max(a,p[i]);else if(i>n+8)b=Math.max(b,p[i]);}return [a,b];})(pv.wave.peaks)');
  expect(halves[0]).toBeGreaterThan(0.45);
  expect(halves[1]).toBeLessThan(0.01);
  await expect(kv(peek)).toContainText('Sample rate8 kHz');
  await expect(kv(peek)).toContainText('Channels1');
  await expect(kv(peek)).toContainText('Bit depth16-bit');
  await expect(kv(peek)).toContainText('Peak-6.0 dBFS');
  await expect(kv(peek)).toContainText('Duration0:04.00');
  await expect(kv(peek)).toContainText(w.app ? 'LoadingStreamed from disk' : 'LoadingRead whole');
  // play, then pause with Space on the view
  await capClick(peek, 'Play (Space)');
  await expect.poll(() => media(page, 'm.currentTime'), { timeout: 10_000 }).toBeGreaterThan(0.2);
  await expect(peek.locator('.cap').getByRole('button', { name: 'Pause (Space)' })).toBeVisible();
  await peek.locator('.audv').focus();
  await page.keyboard.press(' ');
  await expect.poll(() => media(page, 'm.paused')).toBe(true);
  // seek: a click at three quarters of the waveform
  const wf = (await peek.locator('.audv .wf').boundingBox())!;
  await page.mouse.click(wf.x + wf.width * 0.75, wf.y + wf.height / 2);
  await expect.poll(() => media(page, 'Math.round(m.currentTime*10)/10')).toBeCloseTo(3, 0);
  await expect(peek.locator('.au-time b')).toHaveText(/^0:0(2\.9|3\.0|3\.1)$/);
  // speed, loop, volume, mute
  await capClick(peek, 'Playback speed');
  await expect(peek.locator('.cap .txt')).toHaveText('1.5x');
  expect(await media(page, 'm.playbackRate')).toBe(1.5);
  await capClick(peek, 'Loop (L)');
  await expect(peek.locator('.cap').getByRole('button', { name: 'Loop (L)' })).toHaveAttribute('aria-pressed', 'true');
  expect(await media(page, 'm.loop')).toBe(true);
  await peek.locator('.cap input.rg').fill('30');
  await expect.poll(() => media(page, 'Math.round(m.volume*100)')).toBe(30);
  await capClick(peek, 'Mute (M)');
  expect(await media(page, 'm.muted')).toBe(true);
  await checkLog(w, 'wav');
  clean(w);
}

async function checkVideo(w: World, file: string) {
  const { page } = w;
  const peek = await open(w, file);
  await expect(peek.locator('.vidv video')).toBeVisible();
  await expect(kv(peek)).toContainText('Frame size160 x 90');
  await expect(kv(peek)).toContainText('Duration0:02.00');
  await expect(peek.locator('.fv-stat')).toHaveText(/^160 x 90  ·  0:02  ·  \d+ KB$/);
  if (w.app) expect(await media(page, 'm.src')).toMatch(/^http:\/\/novamedia\.localhost\/[0-9a-f]{32}$/);
  // loop on, play: the frame rate is measured from the frames it shows
  await capClick(peek, 'Loop (L)');
  await capClick(peek, 'Play (Space)');
  await expect.poll(() => media(page, 'm.paused')).toBe(false);
  await expect(kv(peek)).toContainText('Frame rate25 fps', { timeout: 15_000 });
  // a click on the picture pauses
  await peek.locator('.vidv').click({ position: { x: 20, y: 20 } });
  await expect.poll(() => media(page, 'm.paused')).toBe(true);
  // frame steps: period forward, comma back
  await peek.locator('.vidv').focus();
  await pv(page, 'pv.p.seek(0.5)');
  await expect.poll(() => pv(page, 'pv.p.frame')).toBe(12);
  await page.keyboard.press('.');
  await expect.poll(() => pv(page, 'pv.p.frame')).toBe(13);
  await capClick(peek, 'Next frame (.)');
  await expect.poll(() => pv(page, 'pv.p.frame')).toBe(14);
  await page.keyboard.press(',');
  await expect.poll(() => pv(page, 'pv.p.frame')).toBe(13);
  await expect(kv(peek)).toContainText('Current frame14');
  // scrub on the timeline
  await peek.locator('.cview').hover({ position: { x: 30, y: 30 } });
  const tl = (await peek.locator('.cap .tl').boundingBox())!;
  await page.mouse.click(tl.x + tl.width * 0.5, tl.y + tl.height / 2);
  await expect.poll(() => media(page, 'Math.round(m.currentTime*10)/10')).toBeCloseTo(1, 0);
  // speed cycles 1x, 1.5x, 2x, 0.5x
  for (const r of ['1.5x', '2x', '0.5x', '1x']) {
    await capClick(peek, 'Playback speed');
    await expect(peek.locator('.cap .txt')).toHaveText(r);
  }
  expect(await media(page, 'm.playbackRate')).toBe(1);
  // the capsule fades while it plays and the pointer rests, and comes back on a move
  await capClick(peek, 'Play (Space)');
  await page.mouse.move(5, 5);
  await expect(peek.locator('.cap')).toHaveClass(/idle/, { timeout: 5000 });
  await peek.locator('.cview').hover({ position: { x: 40, y: 40 } });
  await expect(peek.locator('.cap')).not.toHaveClass(/idle/);
  clean(w);
}

async function checkMp4(w: World) {
  if (w.app) return checkVideo(w, w.files['tiny.mp4']);
  // Playwright's Chromium has no H.264: the view says so plainly and offers nothing broken
  const playable = await w.page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  if (playable) return checkVideo(w, w.files['tiny.mp4']);
  await w.page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await w.page.evaluate((p) => (globalThis as any).eval('openPeek')(p), w.files['tiny.mp4']);
  await expect(w.page.locator('.peek .main .msg')).toContainText('does not play here', { timeout: 20_000 });
  clean(w);
}

/** the log has types, sizes and times; never a file name */
async function checkLog(w: World, type: string) {
  const logged = JSON.stringify(await g(w.page, `log.entries().filter(e=>e.area==='preview')`));
  expect(logged).toContain(`"type":"${type}"`);
  expect(logged).not.toMatch(/alpha\.png|tone\.wav|probe|tiny\.|band\.gif|two\.ico|notes|nebula/);
}

/* a WAV declaring hours of sound would decode to gigabytes: no waveform (a note instead), no crash, it still plays */
async function checkLongAudio(w: World) {
  const { page } = w;
  const peek = await open(w, w.files['long.wav']);
  await expect(peek.locator('.audv .au-note')).toHaveText('Too long for a waveform here: the timeline moves through it.');
  await expect(peek.locator('.audv .tl')).toBeVisible();
  await expect(peek.locator('.audv .wf')).toHaveCount(0);
  await expect(kv(peek)).toContainText('Sample rate48 kHz');
  await expect(kv(peek)).toContainText('Channels2');
  expect(await pv(page, 'pv.wave')).toBeNull();
  await capClick(peek, 'Play (Space)');
  await expect.poll(() => media(page, 'm.currentTime'), { timeout: 10_000 }).toBeGreaterThan(0.1);
  await capClick(peek, 'Pause (Space)');
  clean(w);
}

/* an image declaring 900 megapixels is refused from its header, before any decoding */
async function checkHugeImage(w: World) {
  const { page } = w;
  await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await page.evaluate((p) => (globalThis as any).eval('openPeek')(p), w.files['huge.png']);
  const peek = page.locator('.peek');
  await expect(peek.locator('.big b')).toHaveText('This image is 30,000 x 30,000 pixels, more than Nova previews.');
  await expect(peek.locator('.big button')).toHaveText('Open in its app');
  await expect(peek.locator('.imv')).toHaveCount(0);
  clean(w);
}

const CHECKS: [string, (w: World) => Promise<void>][] = [
  ['a PNG zooms at the pointer, pans with rubber-banding, fits, shows actual size and backdrops', checkPng],
  ['an SVG shows only as an image: its script never runs', checkSvg],
  ['GIF frames, ICO sizes and WebP transparency show in the Inspector', checkGifIcoWebp],
  ['audio plays, seeks on its waveform, and has speed, loop, volume and mute', checkAudio],
  ['a WebM video plays, measures its frame rate, steps frames and scrubs', (w) => checkVideo(w, w.files['tiny.webm'])],
  ['an MP4 plays where the codec is there, and says so plainly where it is not', checkMp4],
  ['audio too long to decode gets no waveform, a note, and still plays', checkLongAudio],
  ['an image over 100 megapixels is refused from its header', checkHugeImage],
];

test.describe.configure({ mode: 'serial' });

test.describe('media previews', { tag: ['@app', '@media'] }, () => {
  let files: Record<MediaName, string> | undefined;
  const ready = async (page: Page) => expect.poll(() => page.evaluate(() => !!(globalThis as any).eval('REAL')), { timeout: 30_000 }).toBe(true);
  for (const [name, check] of CHECKS)
    test(name, async ({ app, sandbox }) => {
      test.setTimeout(120_000);
      if (!files) {
        const dir = path.join(sandbox, 'notes', 'media');
        fs.mkdirSync(dir, { recursive: true });
        const all = mediaFiles();
        files = Object.fromEntries(MEDIA_NAMES.map((n) => { const p = path.join(dir, n); fs.writeFileSync(p, all[n]); return [n, p]; })) as Record<MediaName, string>;
      }
      await ready(app.page);
      await check({ page: app.page, errors: app.consoleErrors, files, app: true });
    });

  test('a 200 MB file streams in ranges: it plays and seeks without the app reading it whole', async ({ app, sandbox }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await ready(page);
    const big = path.join(sandbox, 'notes', 'media', 'big.wav');
    fs.mkdirSync(path.dirname(big), { recursive: true });
    bigWav(big, 200 * 1048576);
    try {
      const priv = () => Number(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${app.pid}).PrivateMemorySize64`], { encoding: 'utf8', windowsHide: true }).trim());
      const ranges: string[] = [];
      page.on('response', (r) => {
        if (r.url().startsWith('http://novamedia.localhost/')) ranges.push(`${r.status()} ${r.headers()['content-range'] ?? ''}`);
      });
      const before = priv();
      const peek = await open({ page, errors: app.consoleErrors, files: {} as any, app: true }, big);
      // too large for a waveform: the plain timeline, and the whole file is never read
      await expect(peek.locator('.audv .tl')).toBeVisible();
      await expect(kv(peek)).toContainText('LoadingStreamed from disk');
      await expect(kv(peek)).toContainText('Sample rate16 kHz');
      const dur = await media(page, 'm.duration');
      expect(dur).toBeGreaterThan(6000);
      for (const f of [0.25, 0.9, 0.5, 0.99, 0.1]) {
        await pv(page, `new Promise(r=>{const m=pv.p.el;m.addEventListener('seeked',()=>r(),{once:true});pv.p.seek(${f}*m.duration);})`);
        expect(Math.abs((await media(page, 'm.currentTime')) - f * dur)).toBeLessThan(1);
      }
      await capClick(peek, 'Play (Space)');
      await expect.poll(() => media(page, 'm.currentTime'), { timeout: 10_000 }).toBeGreaterThan(0.1 * dur + 0.2);
      await capClick(peek, 'Pause (Space)');
      const after = priv();
      // the app process holds at most a few 4 MB chunks at a time, never the 200 MB file
      expect(after - before).toBeLessThan(64 * 1048576);
      // the DevTools protocol sees the scheme's answers: byte ranges, never the whole file
      expect(ranges.length).toBeGreaterThan(2);
      for (const r of ranges) expect(r).toMatch(/^206 bytes \d+-\d+\/209715200$/);
      const logged = JSON.stringify(await g(page, `log.entries().filter(e=>e.area==='preview')`));
      expect(logged).not.toContain('big.wav');
      expect(logged).not.toContain('waveform drawn","data":{"type":"wav","bytes":209715200');
    } finally {
      await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
      await expect.poll(() => { try { fs.rmSync(big, { force: true }); return !fs.existsSync(big); } catch { return false; } }, { timeout: 15_000 }).toBe(true);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a closed preview still answers a read on its way, then its token is gone', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const file = path.join(sandbox, 'notes', 'media', 'closing.webm');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, mediaFiles()['tiny.webm']);
    const peek = await open({ page, errors: app.consoleErrors, files: {} as any, app: true }, file);
    await expect(peek.locator('.vidv video')).toBeVisible();
    // a query gets past WebView2's own media cache; the scheme ignores it
    const load = (u: string) =>
      page.evaluate((u) => new Promise<string>((r) => { const v = document.createElement('video'); v.onloadedmetadata = () => r('meta'); v.onerror = () => r('error'); v.src = u; }), u);
    const src: string = await media(page, 'm.src');
    // closed and read in one step, as a player that still waits for a part of the file
    const late = await page.evaluate(
      (u) => new Promise<string>((r) => { (globalThis as any).eval('closePeek')(true); const v = document.createElement('video'); v.onloadedmetadata = () => r('meta'); v.onerror = () => r('error'); setTimeout(() => (v.src = u), 200); }),
      src + '?late',
    );
    expect(late).toBe('meta');
    expect(app.consoleErrors).toEqual([]);
    let n = 0;
    await expect.poll(() => load(`${src}?gone${n++}`), { timeout: 10_000 }).toBe('error');
    app.consoleErrors.splice(0); // the 404 of the read above
  });

  test('a stream the app dropped is opened again where it was', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const file = path.join(sandbox, 'notes', 'media', 'again.webm');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, mediaFiles()['tiny.webm']);
    const peek = await open({ page, errors: app.consoleErrors, files: {} as any, app: true }, file);
    await expect(peek.locator('.vidv video')).toBeVisible();
    const first: string = await media(page, 'm.src');
    // the token goes away behind the player's back (as when the app drops the least recently used one)
    await page.evaluate((id) => (globalThis as any).eval('desktop').nova.mediaClose(id), first.split('/').pop());
    await pv(page, `(pv.p.el.src=pv.p.el.src+'?gone',pv.p.seek(1))`);
    await expect.poll(() => media(page, 'm.src'), { timeout: 10_000 }).toMatch(/^http:\/\/novamedia\.localhost\/[0-9a-f]{32}$/);
    expect(await media(page, 'm.src')).not.toBe(first);
    await expect.poll(() => media(page, 'm.readyState'), { timeout: 10_000 }).toBeGreaterThan(0);
    await capClick(peek, 'Play (Space)');
    await expect.poll(() => media(page, 'm.currentTime'), { timeout: 10_000 }).toBeGreaterThan(0.1);
    const logged = JSON.stringify(await g(page, `log.entries().filter(e=>e.area==='preview')`));
    expect(logged).toContain('media reopened');
    app.consoleErrors.splice(0, app.consoleErrors.length, ...app.consoleErrors.filter((e) => !/status of 404 \(Not Found\)/.test(e)));
    expect(app.consoleErrors).toEqual([]);
  });

  test('the media scheme serves only a live token for one video or audio file', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const tone = path.join(sandbox, 'notes', 'media', 'tone.wav');
    fs.mkdirSync(path.dirname(tone), { recursive: true });
    if (!fs.existsSync(tone)) fs.writeFileSync(tone, mediaFiles()['tone.wav']);
    /* loads a URL in a fresh <audio>: "meta" when it opened, else the media error code */
    const load = (url: string) =>
      page.evaluate(
        (url) =>
          new Promise<string>((r) => {
            const a = new Audio();
            a.onloadedmetadata = () => r('meta');
            a.onerror = () => r('error ' + a.error?.code);
            setTimeout(() => r('timeout'), 8000);
            a.src = url;
          }),
        url,
      );
    const call = (fn: string, arg: string) =>
      page.evaluate(
        async ({ fn, arg }) => {
          try {
            return { ok: await (globalThis as any).eval('desktop').nova[fn](arg) };
          } catch (e: any) {
            return { err: String(e?.message ?? e) };
          }
        },
        { fn, arg },
      );
    const o: any = await call('mediaOpen', tone);
    expect(o.ok.id).toMatch(/^[0-9a-f]{32}$/);
    expect(o.ok.mime).toBe('audio/wav');
    const url = 'http://novamedia.localhost/' + o.ok.id;
    expect(await load(url)).toBe('meta');
    // other tokens, other paths, a path in place of a token
    expect(await load('http://novamedia.localhost/' + '0'.repeat(32))).toMatch(/^error/);
    expect(await load(url + '/x')).toMatch(/^error/);
    expect(await load('http://novamedia.localhost/' + encodeURIComponent(tone))).toMatch(/^error/);
    expect(await load('http://novamedia.localhost/' + o.ok.id.slice(0, 31))).toMatch(/^error/);
    // only video and audio files can get a token at all
    expect((await call('mediaOpen', path.join(sandbox, 'alpha', 'README.md'))).err).toMatch(/^EINVAL/);
    expect((await call('mediaOpen', path.join(sandbox, 'notes', 'media', 'alpha.png'))).err).toMatch(/^EINVAL/);
    expect((await call('mediaOpen', path.join(sandbox, 'gone.mp4'))).err).toMatch(/^ENOENT/);
    // a closed token stops working
    await call('mediaClose', o.ok.id);
    // (a query only gets past WebView2's own media cache of the earlier load; the scheme ignores it)
    expect(await load(url + '?again')).toMatch(/^error/);
    // the page itself cannot fetch from the scheme (connect-src): only media elements load it
    const fetched = await page.evaluate(async (u) => { try { await fetch(u); return 'fetched'; } catch { return 'blocked'; } }, url);
    expect(fetched).toBe('blocked');
    app.consoleErrors.splice(0, app.consoleErrors.length, ...app.consoleErrors.filter((e) => !/novamedia\.localhost|status of 404 \(Not Found\)/.test(e)));
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('media previews (demo)', { tag: ['@demo', '@media'] }, () => {
  for (const [name, check] of CHECKS)
    test(name, async ({ preview }) => {
      test.setTimeout(120_000);
      const files = await demoFiles(preview.page);
      await check({ page: preview.page, errors: preview.consoleErrors, files });
    });

  test('the demo has a sample of every media type', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    for (const [name, sel] of [
      ['badge.svg', '.imv img'],
      ['loader.gif', '.imv img'],
      ['favicon.ico', '.ico-sizes .is-item'],
      ['hero-dusk.webp', '.imv img'],
      ['narration.wav', '.audv .wf'],
      ['title-card.webm', '.vidv video'],
    ]) {
      await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
      await expect(page.locator('.peek')).toHaveCount(0);
      await page.evaluate((n) => (globalThis as any).eval(`openPeek(dfull(NP+'docs/${n}'))`), name);
      await expect(page.locator('.peek ' + sel).first()).toBeVisible({ timeout: 30_000 });
    }
    expect(consoleErrors).toEqual([]);
  });
});
