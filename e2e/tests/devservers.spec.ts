import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test } from '../fixtures';
import { launchApp, type NovaApp } from '../fixtures/app';
import { REPO, logFiles, sandboxLogs } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * Dev servers and the preview window (round 11, mockups/round11-devservers.html: variant 1's rail, variant 2's
 * Servers tab, variant 3's preview window with its side strip).
 *
 * App: a tiny real server (node, in the sandbox's beta project, started from its package.json "dev" script through
 * the project's right-click menu) prints a Vite-like banner with its Local address. Nova detects it from the terminal
 * and from the PC's TCP table: the dot and port on the rail and the project row, the card and its actions, the Servers
 * tab, the LAN address and QR (NOVA_E2E_LAN fixes the address), the preview loads the page, the device sizes change the
 * frame, a save in the project reloads it, the strip remembers being hidden, the mockup strip lists HTML files and Send
 * to Claude types the pick into a fake agent window, restart and stop work, an orphan listener started outside Nova
 * in the sandbox shows under Other ports and Kill asks first and ends only it, a page in the frame cannot reach Tauri's
 * commands, and the ports are not polled once nothing shows them. Every server binds 127.0.0.1 only (never 0.0.0.0, so
 * Windows Firewall never asks), and every process lives in the sandbox (stop() ends them).
 * Demo: the same with the demo's fake servers.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const FAKE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');

/* ---------------- the pure readers ---------------- */

const VITE = ['', '> songhunt@0.1.0 dev', '> vite', '', '', '  VITE v6.0.3  ready in 473 ms', '', '  ➜  Local:   http://localhost:5173/', '  ➜  Network: use --host to expose', '  ➜  press h + enter to show help'];
const NEXT = ['PS C:\\Code\\Work\\poc> npm run dev', '', '> poc@0.9.0 dev', '> next dev', '', '   ▲ Next.js 15.1.0', '   - Local:        http://localhost:3000', '   - Network:      http://192.168.1.24:3000', '', ' ✓ Starting...', ' ✓ Ready in 2.2s', ' GET / 200 in 2611ms', ' GET /api/runs?limit=20 200 in 31ms'];
const ASTRO = ['PS C:\\Code\\Personal\\showcase> npm run dev -- --host', '', ' astro  v5.1.1 ready in 412 ms', '', '┃ Local    http://localhost:4321/', '┃ Network  http://192.168.1.24:4321/', '', '17:02:11 watching for file changes...'];
const HTTPS = ['C:\\Code\\Personal\\nova>python -m http.server 5517', 'Serving HTTP on :: port 5517 (http://[::]:5517/) ...', '::1 - - [28/Nov/2026 10:00:01] "GET / HTTP/1.1" 200 -'];
const LOCALPY = ['PS C:\\site> python -m http.server 8000 --bind 127.0.0.1', 'Serving HTTP on 127.0.0.1 port 8000 (http://127.0.0.1:8000/) ...'];
const STOPPED = [...VITE, '^C', 'PS C:\\Code\\Work\\songhunt> '];
test.describe('dev server readers', { tag: ['@demo', '@devservers'] }, () => {
  test('terminal output: the address, what it is, local only or not, the LAN address, the command', async ({ preview }) => {
    const { page } = preview;
    const term = (l: string[]) => page.evaluate((lines) => (globalThis as any).eval('AGP').term(lines), l);
    expect(await term(VITE)).toMatchObject({ url: 'http://localhost:5173/', fw: 'Vite 6.0.3', local: true, net: '' });
    expect(await term(NEXT)).toMatchObject({ url: 'http://localhost:3000', fw: 'Next.js 15.1.0', local: false, net: 'http://192.168.1.24:3000', nets: ['http://192.168.1.24:3000'], cmd: 'npm run dev' });
    const two = [...VITE.slice(0, 8), '  ➜  Network: http://172.25.80.1:5173/', '  ➜  Network: http://192.168.1.24:5173/'];
    expect((await term(two)).nets).toEqual(['http://172.25.80.1:5173/', 'http://192.168.1.24:5173/']);
    // the QR takes the printed address on this PC's network, not the first one printed (a WSL adapter)
    expect(await js(page, `svLanUrl({url:'http://localhost:5173/',nets:['http://172.25.80.1:5173/','http://192.168.1.24:5173/']},'192.168.1.24')`)).toBe('http://192.168.1.24:5173/');
    expect(await js(page, `svLanUrl({url:'http://localhost:5173/x',nets:[]},'192.168.1.24')`)).toBe('http://192.168.1.24:5173/x');
    expect(await term(ASTRO)).toMatchObject({ url: 'http://localhost:4321/', fw: 'Astro 5.1.1', local: false, cmd: 'npm run dev -- --host' });
    expect(await term(HTTPS)).toMatchObject({ url: 'http://[::]:5517/', fw: 'http.server', local: false, cmd: 'python -m http.server 5517' });
    expect(await term(LOCALPY)).toMatchObject({ url: 'http://127.0.0.1:8000/', fw: 'http.server', local: true });
    // a prompt after the address: the server has stopped
    expect(await term(STOPPED)).toMatchObject({ url: '', prompt: true });
    expect(await js(page, `svNormUrl('http://[::]:5517/')`)).toBe('http://localhost:5517/');
    expect(await js(page, `svNormUrl('http://0.0.0.0:3000')`)).toBe('http://localhost:3000');
  });

  test('--host and which addresses may open', async ({ preview }) => {
    const { page } = preview;
    expect(await js(page, `[svWithHost('npm run dev'),svWithHost('pnpm run dev -- --open'),svWithHost('yarn dev'),svWithHost('npm run dev -- --host'),svWithHost('npx vite')]`)).toEqual([
      'npm run dev -- --host',
      'pnpm run dev -- --open --host',
      'yarn dev --host',
      'npm run dev -- --host',
      'npx vite --host',
    ]);
    // Python's http.server takes --bind, never --host
    expect(await js(page, `[svWithHost('python -m http.server --bind 127.0.0.1'),svWithHost('python -m http.server 8000'),svWithHost('python -m http.server --bind=127.0.0.1 9000')]`)).toEqual([
      'python -m http.server --bind 0.0.0.0',
      'python -m http.server 8000 --bind 0.0.0.0',
      'python -m http.server --bind 0.0.0.0 9000',
    ]);
    // what Send to Claude types: a file name cannot carry an Enter, an escape sequence or bidi marks
    expect(await js(page, `svSendText('C:\\\\p\\\\mockups\\\\v2-compact.html','C:\\\\p')`)).toBe('Go with v2-compact.html (mockups/v2-compact.html).');
    const evil = await js<string>(page, `svSendText('C:\\\\p\\\\mockups\\\\a\\u202Eloot.html\\r\\nrm -rf x\\u001b[2J.html','C:\\\\p')`);
    expect(evil).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/);
    expect(evil).toBe('Go with aloot.htmlrm -rf x[2J.html (mockups/aloot.htmlrm -rf x[2J.html).');
    expect(await js(page, `['http://localhost:5173/','http://192.168.1.24:5173/x?y=1','http://example.com/','http://localhost:5173/"&calc','file:///C:/x'].map(svUrlOk)`)).toEqual([true, true, false, false, false]);
  });

  test('the QR code is a valid QR symbol of the right size', async ({ preview }) => {
    const { page } = preview;
    // version 2 (25 modules) for a typical LAN address; the finder patterns sit in three corners
    const m = await js<boolean[][]>(page, `QR.matrix('http://192.168.1.24:5173/')`);
    expect(m.length).toBe(25);
    const finder = (x: number, y: number) => [0, 1, 2, 3, 4, 5, 6].every((i) => m[y][x + i] && m[y + 6][x + i] && m[y + i][x] && m[y + i][x + 6]);
    expect(finder(0, 0) && finder(18, 0) && finder(0, 18)).toBe(true);
    // the timing pattern alternates
    expect([8, 9, 10, 11, 12].map((x) => m[6][x])).toEqual([true, false, true, false, true]);
    // longer addresses step up a version; anything past version 10 is refused
    expect((await js<boolean[][]>(page, `QR.matrix('http://192.168.100.200:51730/some/deeper/path?with=query&and=more')`)).length).toBeGreaterThan(25);
    expect(await js(page, `QR.matrix('x'.repeat(400))`)).toBe(null);
    expect(await js(page, `QR.svg('http://192.168.1.24:5173/').startsWith('<svg')`)).toBe(true);
  });
});

/* ---------------- the demo ---------------- */

test.describe('dev servers in the demo', { tag: ['@demo', '@devservers'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('start from the project menu: dot and port on the row and rail, the card, the Servers tab, the QR', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const row = page.locator('#deck-list .pcard.repo', { hasText: 'pixel-notes' });
    await row.click({ button: 'right' });
    await page.locator('.menu .mi', { hasText: 'Start npm run dev' }).click();
    // detected from the terminal: the port badge on the card, its dot on the rail card (whose line says CI failed)
    await expect(row.locator('.sv-badge')).toHaveText('5173', { timeout: 15_000 });
    await expect(row.locator('.sv-badge')).toHaveClass(/running/);
    expect(await js(page, `[...railChips.values()].find(b=>b.dataset.top.endsWith('pixel-notes')).querySelector(':scope>.sv-dot').dataset.svk===svState().servers[0].k`)).toBe(true);
    expect(await js(page, `svState().servers[0].fw`)).toBe('Vite 6.0.3');
    // the card: resting on the port badge
    await row.locator('.sv-badge').hover();
    const card = page.locator('#svcard.on');
    await expect(card).toContainText('pixel-notes');
    await expect(card).toContainText('localhost:5173');
    await expect(card.locator('[data-sv=preview]').first()).toBeVisible();
    await expect(card.locator('[data-sv=restart]')).toBeEnabled();
    await expect(card.locator('.sv-kill')).toHaveText('Kill port 5173');
    await expect(card.locator('.sv-tail')).toContainText('Local');
    // Phone: Vite listens on this PC only, so it offers --host instead of a QR
    await card.locator('[data-sv=qr]').click();
    await expect(card.locator('.sv-qroff')).toContainText('only listens on this PC');
    await card.locator('[data-sv=host]').click();
    await expect.poll(() => js(page, `svState().servers[0].local`), { timeout: 15_000 }).toBe(false);
    expect(await js(page, `svState().servers[0].cmd`)).toBe('npm run dev -- --host');
    await page.mouse.move(1180, 120);
    await expect(page.locator('#svcard.on')).toHaveCount(0);
    // the Servers tab: the server and the Other port (orbit-api, started outside Nova)
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
    const list = page.locator('#sv-list .sv-card');
    await expect(list).toHaveCount(1);
    await expect(list.first()).toContainText('pixel-notes');
    await expect(list.first().locator('.sv-lan')).toHaveText('http://192.168.1.24:5173/');
    await list.first().locator('.sv-urls [data-sv=qr]').click();
    await expect(list.first().locator('.sv-qr svg')).toHaveCount(1);
    expect(await list.first().locator('.sv-qr').getAttribute('data-qr')).toBe('http://192.168.1.24:5173/');
    await expect(page.locator('#sv-other .sv-card')).toHaveCount(1);
    await expect(page.locator('#sv-other .sv-card')).toContainText('orbit-api.exe');
    await expect(page.locator('#ck-panel [data-ckn=servers]')).toHaveText('2');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Kill port asks first, naming the process, and ends only it', async ({ preview }) => {
    const { page } = preview;
    // nothing is asked for until the Servers tab shows
    await expect.poll(() => js(page, `!!SV.b`), { timeout: 10_000 }).toBe(true);
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
    await expect.poll(() => js(page, `SV.ports.length`), { timeout: 10_000 }).toBe(1);
    await page.locator('#sv-other [data-sv=kill]').click();
    const dlg = page.locator('.dlg');
    await expect(dlg.locator('h3')).toHaveText('End orbit-api.exe on port 8080?');
    await expect(dlg.locator('pre')).toContainText('PID 30412');
    await dlg.locator('button', { hasText: 'Cancel' }).click();
    expect(await js(page, `SV.ports.length`)).toBe(1);
    await page.locator('#sv-other [data-sv=kill]').click();
    await page.locator('.dlg button', { hasText: 'End orbit-api.exe' }).click();
    await expect.poll(() => js(page, `SV.ports.length`)).toBe(0);
    await expect(page.locator('#sv-other .sv-card')).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the preview window: device sizes, reload on save, the strip remembered, mockups sent to Claude, restart and stop', async ({ preview }) => {
    test.setTimeout(90_000);
    const { page } = preview;
    await smallWindows(page);
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `svRun(${JSON.stringify(top)},'npm run dev')`);
    await expect.poll(() => js(page, `svState().servers.find(s=>s.st==='running')?.port`), { timeout: 15_000 }).toBe(5173);
    // a Claude window in the project (it gets the mockup pick)
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await js(page, `svPreview(svState().servers[0])`);
    const win = page.locator('section.tile.k-preview');
    await expect(win).toHaveCount(1);
    await expect.poll(() => js(page, `svPreviews()[0].pv.loads`), { timeout: 10_000 }).toBeGreaterThan(0);
    expect(await js(page, `svPreviews()[0].pv.fr.srcdoc.includes('pixel-notes')`)).toBe(true);
    await expect(win.locator('.wv-url input')).toHaveValue('http://localhost:5173/');
    // device sizes: the frame is 375 wide on a phone, 768 on a tablet, the stage's width on desktop
    await win.locator('[data-wvd=phone]').click();
    expect(await js(page, `svPreviews()[0].pv.fr.offsetWidth`)).toBe(375);
    await expect(win.locator('.wv-size')).toContainText('375 x 812');
    await win.locator('[data-wv=rot]').click();
    expect(await js(page, `svPreviews()[0].pv.fr.offsetWidth`)).toBe(812);
    await win.locator('[data-wv=rot]').click();
    await win.locator('[data-wvd=tablet]').click();
    expect(await js(page, `svPreviews()[0].pv.fr.offsetWidth`)).toBe(768);
    await win.locator('[data-wvd=desktop]').click();
    expect(await js(page, `svPreviews()[0].pv.fr.offsetWidth===svPreviews()[0].el.querySelector('.wv-stage').clientWidth`)).toBe(true);
    // reload on save: off for a server that reloads the page itself (Vite); turned on, a save reloads it once
    expect(await js(page, `svPreviews()[0].pv.live`)).toBe(false);
    await expect(win.locator('[data-wv=live]')).toHaveAttribute('aria-pressed', 'false');
    await win.locator('[data-wv=live]').click();
    await page.waitForTimeout(1600);
    const loads = await js<number>(page, `svPreviews()[0].pv.loads`);
    await js(page, `openPeek(${JSON.stringify(top + '/src/App.tsx')})`);
    const ta = page.locator('.peek textarea');
    await expect(ta).toBeVisible();
    await ta.fill('export default function App() {\n  return <main className="notes">Saved</main>;\n}\n');
    await ta.press('Control+s');
    await page.keyboard.press('Escape');
    await expect.poll(() => js(page, `svPreviews()[0].pv.saveReloads`), { timeout: 5000 }).toBe(1);
    await expect.poll(() => js(page, `svPreviews()[0].pv.loads`), { timeout: 5000 }).toBeGreaterThan(loads);
    await page.waitForTimeout(2000);
    expect(await js(page, `svPreviews()[0].pv.saveReloads`)).toBe(1);
    // the strip: hidden, remembered for the next preview window
    await expect(win.locator('.wv-strip')).toBeVisible();
    await win.locator('[data-wv=strip]').click();
    await expect(win.locator('.wv-strip')).toBeHidden();
    expect(await js(page, `store.get('canvas-terminal-preview').strip`)).toBe(false);
    await win.locator('[data-wv=strip]').click();
    // Mockups: the project's mockups folder, three files; view one, pick it, send it to the Claude window
    await win.locator('[data-wvt=mockups]').click();
    await expect(win.locator('.wv-mh code')).toHaveText('mockups');
    await expect(win.locator('.sv-mk')).toHaveCount(3);
    // thumbnails load as they scroll into view (an IntersectionObserver on the list); since round 59 A pins Send to
    // Claude under the list, the list is shorter and the third may start below its fold: scroll it in, then all three
    await expect(win.locator('.sv-mk iframe').first()).toBeAttached();
    await win.locator('.sv-mk', { hasText: 'v3-floating' }).scrollIntoViewIfNeeded();
    await expect(win.locator('.sv-mk iframe')).toHaveCount(3);
    await win.locator('.sv-mk', { hasText: 'v2-compact' }).click();
    await expect.poll(() => js(page, `svPreviews()[0].pv.mock?.endsWith('v2-compact.html')`)).toBe(true);
    await expect(win.locator('.wv-url input')).toHaveValue('mockups/v2-compact.html');
    await win.locator('.sv-mk', { hasText: 'v2-compact' }).click();
    await expect(win.locator('.sv-mk[aria-pressed=true]')).toHaveCount(1);
    await expect(win.locator('.wv-send')).toContainText('To Claude in pixel-notes');
    await win.locator('[data-wv=send]').click();
    await expect.poll(() => js(page, `ckLines(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}),40).join('\\n')`), { timeout: 10_000 }).toContain('Go with v2-compact.html (mockups/v2-compact.html).');
    // back to the server, then restart and stop it from the strip's Server pane
    await win.locator('[data-wv=pick]').click();
    await page.locator('.menu .mi', { hasText: ':5173' }).click();
    await expect(win.locator('.wv-url input')).toHaveValue('http://localhost:5173/');
    await win.locator('[data-wvt=server]').click();
    await expect(win.locator('.wv-sb .sv-tail')).toContainText('Local');
    await win.locator('.wv-sb [data-sv=restart]').click();
    await expect.poll(() => js(page, `svState().servers[0].st`), { timeout: 10_000 }).toBe('running');
    await expect.poll(() => js(page, `ckLines(tiles.find(t=>t.kind==='term'&&t.svCmd),80).filter(l=>/VITE v6/.test(l)).length`), { timeout: 10_000 }).toBe(2);
    await win.locator('.wv-sb [data-sv=stop]').click();
    await expect.poll(() => js(page, `svState().servers[0].st`), { timeout: 10_000 }).toBe('stopped');
    await expect(win).toHaveClass(/\bdown\b|tile/);
    await expect.poll(() => js(page, `svPreviews()[0].pv.down`)).toBe(true);
    await expect(win.locator('.wv-over h4')).toHaveText('pixel-notes is not running');
    // Start in the preview's overlay runs it again in its terminal
    await win.locator('.wv-over [data-wvs=start]').click();
    await expect.poll(() => js(page, `svState().servers[0].st`), { timeout: 10_000 }).toBe('running');
    await expect.poll(() => js(page, `svPreviews()[0].pv.down`)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a mockup window: the list survives the other tabs, and Phone and Server can start what they need', async ({ preview }) => {
    test.setTimeout(90_000);
    const { page } = preview;
    await smallWindows(page);
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `(()=>{const t=openPreview({top:${JSON.stringify(top)}});svPvMocks(t,null,true);})()`);
    const win = page.locator('section.tile.k-preview');
    const pane = win.locator('.wv-sb');
    await expect(win.locator('.sv-mk')).toHaveCount(3);
    await win.locator('.sv-mk', { hasText: 'v2-compact' }).click();
    // there and back: the list, its thumbnails and the one shown are all there again
    for (const tab of ['phone', 'server']) {
      await win.locator(`[data-wvt=${tab}]`).click();
      await expect(win.locator('.sv-mk')).toHaveCount(0);
      await win.locator('[data-wvt=mockups]').click();
      await expect(win.locator('.sv-mk')).toHaveCount(3);
      await expect(win.locator('.sv-mk.cur')).toContainText('v2-compact');
    }
    await win.locator('[data-wvt=phone]').click();
    await win.locator('[data-wvt=server]').click();
    await win.locator('[data-wvt=mockups]').click();
    await expect(win.locator('.sv-mk')).toHaveCount(3);

    // Server: the mockup's folder, the project's own commands, and another project
    await win.locator('[data-wvt=server]').click();
    await expect(pane.locator('[data-wvs=serve]')).toHaveText('Serve this mockup');
    await expect(pane.locator('[data-wvs=run]').first()).toContainText('npm run dev');
    await expect(pane.locator('[data-wvs=project]')).toBeVisible();

    // Phone: says what it opens up, then one click serves the folder on the network and shows this mockup's address
    await win.locator('[data-wvt=phone]').click();
    await expect(pane).toContainText('anyone on your network');
    await pane.locator('[data-wvs=serve]').click();
    await expect(win.locator('.wv-url input')).toHaveValue(/^http:\/\/localhost:\d+\/v2-compact\.html$/, { timeout: 20_000 });
    const s = await js<{ cwd: string; cmd: string; local: boolean }>(page, `(s=>({cwd:s.t.cwd,cmd:s.cmd,local:!!s.local}))(svFind(svPreviews()[0].pv.k))`);
    expect(s.cwd).toBe(await js(page, `dfull('pixel-notes/mockups')`));
    expect(s.cmd).toMatch(/^python -m http\.server \d+ --bind 0\.0\.0\.0$/);
    expect(s.local).toBe(false);
    await expect(pane.locator('.sv-qr')).toHaveAttribute('data-qr', /^http:\/\/192\.168\.1\.24:\d+\/v2-compact\.html$/);
    // the preview stays in front of the terminal it started
    expect(await js(page, `front===svPreviews()[0]`)).toBe(true);

    // another mockup from the same folder uses the server that runs
    await win.locator('[data-wvt=mockups]').click();
    await win.locator('.sv-mk', { hasText: 'v1-classic' }).click();
    await win.locator('[data-wvt=phone]').click();
    const terms = await js<number>(page, `tiles.filter(t=>t.kind==='term').length`);
    await pane.locator('[data-wvs=serve]').click();
    await expect(pane.locator('.sv-qr')).toHaveAttribute('data-qr', /\/v1-classic\.html$/);
    expect(await js(page, `tiles.filter(t=>t.kind==='term').length`)).toBe(terms);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a preview with no server starts a project from its Server tab', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await smallWindows(page);
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, `SVP.tab='server';openPreview({top:dfull('scripts')});1`);
    const win = page.locator('section.tile.k-preview');
    const pane = win.locator('.wv-sb');
    // a folder with nothing to start says so, and another project can be chosen
    await expect(pane).toContainText('Nothing to start in scripts');
    await expect(pane.locator('[data-wvs=run]')).toHaveCount(0);
    await pane.locator('[data-wvs=project]').click();
    await page.locator('.menu .mi', { hasText: 'pixel-notes' }).click();
    await pane.locator('[data-wvs=run]', { hasText: 'npm run dev' }).click();
    await expect(pane).toContainText(/Starting|Local/);
    await expect(win.locator('.wv-url input')).toHaveValue('http://localhost:5173/', { timeout: 20_000 });
    await expect(pane.locator('.sv-tail')).toContainText('Local');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('ports are only polled while something shows them', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `!!SV.b`), { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(3500);
    expect(await js(page, `SV.polls`)).toBe(0);
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
    await expect.poll(() => js(page, `SV.polls`)).toBeGreaterThan(0);
    expect(await js(page, `!!SV.timer`)).toBe(true);
    await page.keyboard.press('Control+Period');
    expect(await js(page, `!!SV.timer`)).toBe(false);
    const n = await js<number>(page, `SV.polls`);
    await page.waitForTimeout(3500);
    expect(await js(page, `SV.polls`)).toBe(n);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/* ---------------- the app ---------------- */

/** A free TCP port on 127.0.0.1. */
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}
/** Whether something accepts connections on 127.0.0.1:port. */
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const c = net.connect({ port, host: '127.0.0.1' });
    c.once('connect', () => (c.destroy(), resolve(true)));
    c.once('error', () => resolve(false));
  });

/* A tiny dev server: serves its folder on 127.0.0.1 only (never 0.0.0.0: Windows Firewall would ask), prints a Vite-like
   banner, logs requests and its own arguments, takes the probe page's report. */
const SERVER = `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2]);
fs.appendFileSync(path.join(dir, 'started.log'), process.argv.slice(2).join(' ') + '\\n');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  fs.appendFileSync(path.join(dir, 'requests.log'), req.method + ' ' + u.pathname + '\\n');
  if (u.pathname.startsWith('/report')) { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { fs.writeFileSync(path.join(dir, 'probe-' + u.pathname.slice(1) + '.json'), b); res.writeHead(204).end(); }); return; }
  const f = path.join(dir, u.pathname === '/' ? 'index.html' : u.pathname.slice(1));
  if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return void res.writeHead(404).end('not found');
  let body = fs.readFileSync(f, 'utf8');
  if (f.endsWith('probe.html')) body = body.replace('PWNED', JSON.stringify(path.join(dir, 'pwned.txt')));
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}).listen(port, '127.0.0.1', () => {
  console.log('\\n  VITE v6.0.3  ready in 42 ms\\n\\n  \\u279c  Local:   http://localhost:' + port + '/\\n  \\u279c  Network: use --host to expose\\n');
});
`;
/* A process that prints a dev server address and ignores Ctrl+C (it never listens itself) */
const STUBBORN = `process.on('SIGINT', () => {});
console.log('  Local:   http://localhost:' + process.argv[2] + '/');
setInterval(() => {}, 1000);
`;
/* A dev page that calls alert() over and over: with no allow-modals nothing shows, nothing blocks Nova */
const ALERTS = `<!doctype html><title>alerts</title><h1>Alerts</h1><script>
let n = 0;
const t = setInterval(() => { try { alert('x'); } catch (e) {} if (++n >= 50) { clearInterval(t); fetch('/report-alert', { method: 'POST', body: String(n) }); } }, 10);
</script>`;
/* An orphan listener: started by the test, outside Nova, in the sandbox */
const ORPHAN = `import http from 'node:http';
http.createServer((req, res) => res.end('orphan')).listen(Number(process.argv[2]), '127.0.0.1');
`;
/* The probe: a page in the preview frame that tries every way to reach Nova's commands, then reports */
const PROBE = `<!doctype html><title>probe</title><h1>Probe</h1><script>
(async () => {
  const r = {}, target = PWNED;
  // the key Tauri's own script sends: caught from its fetch, then used directly
  let key = '';
  const of = window.fetch;
  window.fetch = function (u, o) { try { key = key || new Headers(o && o.headers).get('Tauri-Invoke-Key') || ''; } catch (e) {} return of.apply(this, arguments); };
  r.tauri = typeof window.__TAURI__;
  r.internals = typeof window.__TAURI_INTERNALS__;
  // a call that never answers (Tauri falls back to a postMessage WebView2 does not deliver from a frame) counts as refused
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), ms))]);
  try { await within(window.__TAURI_INTERNALS__.invoke('nova_write_file', { path: target, data: 'pwned' }), 3000); r.invoke = 'ran'; }
  catch (e) { r.invoke = 'refused: ' + String((e && e.message) || e).slice(0, 160); }
  r.key = !!key;
  window.fetch = of;
  try {
    const res = await within(fetch('http://ipc.localhost/nova_write_file', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Tauri-Callback': '1', 'Tauri-Error': '2', 'Tauri-Invoke-Key': key }, body: JSON.stringify({ path: target, data: 'pwned' }) }), 3000);
    r.fetch = res.status + ' ' + (res.headers.get('Tauri-Response') || '-') + ' ' + (await res.text()).slice(0, 160);
  } catch (e) { r.fetch = 'refused: ' + String(e).slice(0, 80); }
  try { r.parent = typeof parent.document; } catch (e) { r.parent = 'refused'; }
  try { r.parentTauri = typeof parent.__TAURI__; } catch (e) { r.parentTauri = 'refused'; }
  try { top.location.href = 'about:blank#probe'; r.top = 'tried'; } catch (e) { r.top = 'refused'; }
  await fetch('/report', { method: 'POST', body: JSON.stringify(r) });
})();
</script>`;

/* The channel thief: Tauri keeps a channel message of 8 KB or more in a per-webview queue until the page fetches it
   by its id (plugin:__TAURI_CHANNEL__|fetch, ids counting up per webview). A frame that can call that command takes
   the message away from Nova. This page sweeps the ids from the live counter (the test reads Nova's own fetches and
   serves it as /hint.json) while a terminal floods: it must get nothing. Tauri's internals must be in the frame (that
   is what makes the attack possible at all); without them the page reports and the test fails. */
const THIEF = `<!doctype html><title>thief</title><h1>Thief</h1><script>
(async () => {
  const r = { stolen: 0, bytes: 0, tried: 0, errors: {}, from: -1 };
  const I = window.__TAURI_INTERNALS__;
  r.internals = typeof I;
  if (!I || !I.invoke) { await fetch('/report-thief', { method: 'POST', body: JSON.stringify(r) }); return; }
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), ms))]);
  const hint = await fetch('/hint.json').then((x) => x.json()).catch(() => ({ id: 0 }));
  let lo = Math.max(0, hint.id);
  r.from = lo;
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    const ids = [];
    for (let id = lo; id < lo + 100; id++) ids.push(id);
    await Promise.all(ids.map((id) => within(I.invoke('plugin:__TAURI_CHANNEL__|fetch', null, { headers: { 'Tauri-Channel-Id': String(id) } }), 2000)
      .then((v) => { r.stolen++; r.bytes += JSON.stringify(v).length; },
            (e) => { const k = String((e && e.message) || e).slice(0, 60); r.errors[k] = (r.errors[k] || 0) + 1; })
      .finally(() => r.tried++)));
    lo += 25;
  }
  await fetch('/report-thief', { method: 'POST', body: JSON.stringify(r) });
})();
</script>`;
/* A terminal flood: lines of 150 characters for `ms`, then a count (every batch of output is well over 8 KB) */
const FLOOD = `const end = Date.now() + Number(process.argv[2]);
let n = 0;
const t = setInterval(() => {
  for (let i = 0; i < 200; i++) console.log('x'.repeat(150) + ' ' + n++);
  if (Date.now() > end) { clearInterval(t); console.log('flood done ' + n); }
}, 20);
`;

test.describe('dev servers and the preview window in the app', { tag: ['@app', '@devservers'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let root = '';
  let beta = '';
  let app: NovaApp;
  let stop: () => Promise<void>;
  let port = 0;
  let orphanPort = 0;
  let orphan: ChildProcess | null = null;
  const LAN = '192.168.77.5';
  const fakeLog = () => path.join(root, 'fake-claude.log');
  const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean) : []);
  const server = (p: Page) =>
    js<any>(p, `(()=>{const s=svState().servers.find(x=>x.top&&/beta$/i.test(x.top));return s?{st:s.st,port:s.port,url:s.url,fw:s.fw,cmd:s.cmd,local:s.local,pid:s.p?.pid??0,k:s.k}:null})()`);
  const pv = (p: Page, expr: string) => js<any>(p, `(()=>{const t=svPreviews()[0];return t?(${expr}):null})()`);

  test.beforeAll(async () => {
    root = makeSandbox();
    beta = path.join(root, 'beta');
    port = await freePort();
    orphanPort = await freePort();
    fs.writeFileSync(path.join(beta, 'server.mjs'), SERVER);
    const pkg = JSON.parse(fs.readFileSync(path.join(beta, 'package.json'), 'utf8'));
    pkg.scripts.dev = `node server.mjs ${port}`;
    fs.writeFileSync(path.join(beta, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
    fs.writeFileSync(path.join(beta, 'probe.html'), PROBE);
    fs.writeFileSync(path.join(beta, 'thief.html'), THIEF);
    fs.writeFileSync(path.join(beta, 'flood.mjs'), FLOOD);
    fs.mkdirSync(path.join(beta, 'mockups'));
    fs.writeFileSync(path.join(beta, 'mockups', 'v1-classic.html'), '<!doctype html><title>v1</title><h1>Classic bar</h1>');
    fs.writeFileSync(path.join(beta, 'mockups', 'v2-compact.html'), '<!doctype html><title>v2</title><h1>Compact dock</h1>');
    fs.writeFileSync(path.join(root, 'alpha', 'orphan.mjs'), ORPHAN);
    fs.writeFileSync(path.join(root, 'alpha', 'stubborn.mjs'), STUBBORN);
    fs.writeFileSync(path.join(beta, 'alerts.html'), ALERTS);
    ({ app, stop } = await launchApp(root, { NOVA_E2E_LAN: LAN }));
    await expect.poll(() => js<number>(app.page, 'tiles.filter(t=>t.term).length'), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => js<boolean>(app.page, '!!SV.b&&REPOS.size>=2'), { timeout: 20_000 }).toBe(true);
  });
  test.afterAll(async () => {
    try {
      orphan?.kill();
    } catch {}
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('started from the project menu: detected, a dot and its port on the row and the rail, the card', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    expect(await js(page, `SV.b.kind`)).toBe('tauri');
    const row = page.locator('#deck-list .pcard.repo', { hasText: 'beta' });
    await row.click({ button: 'right' });
    await page.locator('.menu .mi', { hasText: 'Start npm run dev' }).click();
    await expect.poll(() => server(page).then((s) => s?.st), { timeout: 30_000 }).toBe('running');
    expect(await server(page)).toMatchObject({ port, url: `http://localhost:${port}/`, fw: 'Vite 6.0.3', cmd: 'npm run dev', local: true });
    expect(await listening(port)).toBe(true);
    await expect(row.locator('.sv-badge')).toHaveText(String(port));
    expect(await js(page, `[...railChips.values()].find(b=>/beta$/i.test(b.dataset.top)).querySelector('.rs.srv').textContent`)).toBe(':' + port);
    // the card (resting on the port badge): it asks for the ports, which tie the listener to the terminal and the project
    await row.locator('.sv-badge').hover();
    const card = page.locator('#svcard.on');
    await expect(card).toContainText('beta');
    await expect(card.locator('.sv-link')).toHaveText(`localhost:${port}`);
    await expect(card.locator('.sv-tail')).toContainText('Local');
    await expect.poll(() => server(page).then((x) => x.pid), { timeout: 10_000 }).toBeGreaterThan(0);
    const p = await js<any>(page, `SV.ports.find(p=>p.port===${port})`);
    expect(p.name.toLowerCase()).toBe('node.exe');
    expect(p.term).toBe(await js(page, `tiles.find(t=>t.svCmd).sess.pid`));
    expect(p.top.toLowerCase()).toBe(beta.toLowerCase());
    expect(p.localOnly).toBe(true);
    await expect(card.locator('.sv-foot')).toContainText(`node.exe ${p.pid}`);
    await expect(card.locator('.sv-kill')).toHaveText(`Kill port ${port}`);
    // Restart says what it runs: the command Nova started, not one read from the screen
    await expect(card.locator('[data-sv=restart]')).toHaveAttribute('data-tip', 'Restart: Ctrl+C, then npm run dev');
    // Phone: a Vite server on this PC only offers --host instead of a QR
    await card.locator('[data-sv=qr]').click();
    await expect(card.locator('.sv-qroff')).toContainText('only listens on this PC');
    await expect(card.locator('[data-sv=host]')).toBeVisible();
    await page.mouse.move(1150, 90);
    await expect(page.locator('#svcard.on')).toHaveCount(0);
    // the log: what was found and counts, never command lines
    const log = logFiles(sandboxLogs(root)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(log).toContain('detected');
    expect(log).not.toContain('server.mjs');
  });

  test('the Servers tab lists it with its local and LAN addresses; the QR carries the LAN address', async () => {
    const { page } = app;
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
    const card = page.locator('#sv-list .sv-card');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('beta');
    await expect(card.locator('.sv-urls [data-sv=preview]')).toHaveText(`http://localhost:${port}/`);
    await expect(card.locator('.sv-urls [data-sv=host]')).toHaveText('--host');
    await expect(card.locator('.sv-urls .sv-off')).toHaveText('off, this PC only');
    await expect.poll(() => js(page, `SV.lan`), { timeout: 10_000 }).toBe(LAN);
    // the QR as it shows once the server listens on the network
    const html = await js<string>(page, `svQrHTML({...svState().servers.find(s=>s.port===${port}),local:false})`);
    expect(html).toContain(`data-qr="http://${LAN}:${port}/"`);
    expect(html).toContain('<svg');
    await expect(page.locator('#ck-panel [data-ckn=servers]')).toHaveText('1');
    await page.keyboard.press('Control+Period');
  });

  test('the preview loads the page; device sizes; a save in the project reloads it; the strip is remembered', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    await js(page, `svPreview(svState().servers.find(s=>s.port===${port}))`);
    const win = page.locator('section.tile.k-preview');
    await expect(win).toHaveCount(1);
    await expect.poll(() => pv(page, 't.pv.loads'), { timeout: 15_000 }).toBeGreaterThan(0);
    // the app: the dev page sits inside the dev wrapper (novadev.localhost, no script), never straight in Nova's page
    expect(await pv(page, 't.pv.fr.src')).toBe(`http://novadev.localhost/?u=${encodeURIComponent(`http://localhost:${port}/`)}`);
    const frame = page.frameLocator('section.tile.k-preview .wv-frame iframe').frameLocator('iframe');
    await expect(frame.locator('h1')).toHaveText('Beta');
    expect(lines(path.join(beta, 'requests.log'))).toContain('GET /');
    // sandboxed, never with top navigation
    expect(await pv(page, `t.pv.fr.getAttribute('sandbox')`)).toBe('allow-scripts allow-same-origin allow-forms');
    await win.locator('[data-wvd=phone]').click();
    expect(await pv(page, 't.pv.fr.offsetWidth')).toBe(375);
    await win.locator('[data-wvd=tablet]').click();
    expect(await pv(page, 't.pv.fr.offsetWidth')).toBe(768);
    await win.locator('[data-wvd=desktop]').click();
    // reload on save: off for this Vite server (it reloads the page itself); turned on, a change in the project
    // (outside Nova, through the watcher) reloads the page once; the server's own log of that request does not
    expect(await pv(page, 't.pv.live')).toBe(false);
    await win.locator('[data-wv=live]').click();
    await page.waitForTimeout(1600);
    const getsOf = () => lines(path.join(beta, 'requests.log')).filter((l) => l === 'GET /').length;
    const gets = getsOf();
    fs.writeFileSync(path.join(beta, 'index.html'), '<h1>Beta saved</h1>\n');
    await expect.poll(() => pv(page, 't.pv.saveReloads'), { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(frame.locator('h1')).toHaveText('Beta saved');
    expect(getsOf()).toBe(gets + 1);
    // no loop: the reload's own request.log line, written right after the load, reloads nothing
    await page.waitForTimeout(3500);
    expect(getsOf()).toBe(gets + 1);
    expect(await pv(page, 't.pv.saveReloads')).toBe(1);
    // an HTML preview (scripts on) that sets its location to the dev server stays where it is
    fs.writeFileSync(path.join(beta, 'nav.html'), `<!doctype html><p id="o">nav</p><script>setTimeout(()=>{location.href='http://localhost:${port}/from-html-preview'},300)</script>`);
    await js(page, `openPeek(${JSON.stringify(path.join(beta, 'nav.html'))})`);
    // Run scripts, once the preview has its page (the switch is drawn with it)
    await expect(page.locator('.peek iframe')).toHaveAttribute('src', /^http:\/\/novapreview\.localhost\//);
    await page.locator('.peek .insp-in [data-sw]').click();
    await expect(page.locator('.peek iframe')).toHaveAttribute('sandbox', 'allow-scripts', { timeout: 15_000 });
    // the app CSP's frame-src names no localhost (the dev page lives in the novadev wrapper), so the request never
    // leaves; Rust's per-frame guard (frame_allows, unit-tested) would cancel it too. The page stays where it was.
    await page.waitForTimeout(3000);
    expect(lines(path.join(beta, 'requests.log'))).not.toContain('GET /from-html-preview');
    const peekFrame = page.frames().find((f) => f.url().startsWith('http://novapreview.localhost/') && f !== page.mainFrame());
    expect(page.frames().some((f) => /from-html-preview/.test(f.url()))).toBe(false);
    expect(peekFrame).toBeTruthy();
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);
    await js(page, `bringToFront(svPreviews()[0])`);
    // the strip: hidden, and a new preview window opens without it
    await win.locator('[data-wv=strip]').click();
    await expect(win.locator('.wv-strip')).toBeHidden();
    await js(page, `closeTile(svPreviews()[0])`);
    await expect(win).toHaveCount(0);
    await js(page, `svPreview(svState().servers.find(s=>s.port===${port}))`);
    await expect(win).toHaveCount(1);
    await expect(win.locator('.wv-strip')).toBeHidden();
    await win.locator('[data-wv=strip]').click();
    await expect(win.locator('.wv-strip')).toBeVisible();
    expect(await js(page, `store.get('canvas-terminal-preview').strip`)).toBe(true);
  });

  test('the Mockups strip lists the HTML files; Send to Claude types the pick into the agent window', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    const env = `$env:FAKE_CLAUDE_LOG='${fakeLog().replace(/'/g, "''")}'`;
    await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`${env}; node '${FAKE}'`)})`);
    await js(page, `openAgent(${JSON.stringify(beta)},{cmd:CK.agentCmd()})`);
    await expect.poll(() => lines(fakeLog()).some((l) => l.includes('"start"')), { timeout: 30_000 }).toBe(true);
    await js(page, `bringToFront(svPreviews()[0])`);
    const win = page.locator('section.tile.k-preview');
    await win.locator('[data-wvt=mockups]').click();
    await expect(win.locator('.wv-mh code')).toHaveText('mockups');
    await expect(win.locator('.sv-mk')).toHaveCount(2);
    await expect(win.locator('.sv-mk iframe')).toHaveCount(2);
    // thumbnails: no scripts, no same origin, from the preview origin
    expect(await pv(page, `[...t.el.querySelectorAll('.sv-mk iframe')].every(f=>f.getAttribute('sandbox')===''&&f.src.startsWith('http://novapreview.localhost/'))`)).toBe(true);
    await win.locator('.sv-mk', { hasText: 'v1-classic' }).click();
    await expect(win.locator('.wv-url input')).toHaveValue('mockups/v1-classic.html');
    await expect(page.frameLocator('section.tile.k-preview .wv-frame iframe').locator('h1')).toHaveText('Classic bar');
    await win.locator('.sv-mk', { hasText: 'v1-classic' }).click();
    await expect(win.locator('.sv-mk[aria-pressed=true]')).toHaveCount(1);
    await expect(win.locator('.wv-send')).toContainText('To Claude in beta');
    await win.locator('[data-wv=send]').click();
    await expect
      .poll(() => lines(fakeLog()).map((l) => JSON.parse(l)).filter((r) => r.ev === 'prompt').map((r) => r.text), { timeout: 15_000 })
      .toContain('Go with v1-classic.html (mockups/v1-classic.html).');
    // the Claude window came forward; back to the preview and its server
    await js(page, `bringToFront(svPreviews()[0])`);
    await win.locator('[data-wv=pick]').click();
    await page.locator('.menu .mi', { hasText: `:${port}` }).click();
    await expect(win.locator('.wv-url input')).toHaveValue(`http://localhost:${port}/`);
  });

  test('a page in the preview frame cannot reach Nova: no command runs, no parent, no top navigation', async () => {
    test.setTimeout(60_000);
    const { page } = app;
    const win = page.locator('section.tile.k-preview');
    const input = win.locator('.wv-url input');
    // only addresses on this PC
    await input.fill('http://example.com/');
    await input.press('Enter');
    await expect(win.locator('.wv-url.bad')).toHaveCount(1);
    expect(await pv(page, 't.pv.url')).toBe(`http://localhost:${port}/`);
    await input.fill(`localhost:${port}/probe.html`);
    await input.press('Enter');
    const report = path.join(beta, 'probe-report.json');
    await expect.poll(() => fs.existsSync(report), { timeout: 20_000 }).toBe(true);
    const r = JSON.parse(fs.readFileSync(report, 'utf8'));
    expect(fs.existsSync(path.join(beta, 'pwned.txt'))).toBe(false);
    expect(r.tauri).toBe('undefined');
    // Tauri's own invoke, with its real key, is refused for this origin (no capability names it); so is a direct call
    if (r.internals !== 'undefined') {
      expect(r.invoke).toMatch(/^refused/);
      expect(r.key).toBe(true);
    }
    expect(r.fetch).not.toMatch(/^200 ok /);
    expect(r.parent).toBe('refused');
    expect(r.parentTauri).toBe('refused');
    // Nova's page is still Nova
    expect(await js(page, `tiles.length>0&&location.hostname`)).toBe('tauri.localhost');
    expect(await pv(page, 't.pv.url')).toBe(`http://localhost:${port}/probe.html`);
    // alert() fifty times: the frame has no modals, so no dialog shows and Nova keeps answering
    let dialogs = 0;
    const onDialog = (d: { dismiss: () => Promise<void> }) => { dialogs++; void d.dismiss(); };
    page.on('dialog', onDialog);
    await input.fill(`localhost:${port}/alerts.html`);
    await input.press('Enter');
    await expect.poll(() => fs.existsSync(path.join(beta, 'probe-report-alert.json')), { timeout: 15_000 }).toBe(true);
    expect(fs.readFileSync(path.join(beta, 'probe-report-alert.json'), 'utf8')).toBe('50');
    expect(dialogs).toBe(0);
    expect(await js(page, `1+1`)).toBe(2);
    page.off('dialog', onDialog);
    expect(await pv(page, `t.pv.fr.getAttribute('sandbox')`)).not.toContain('allow-modals');
  });

  test('a page in the preview frame cannot take a terminal output from its channel', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    const win = page.locator('section.tile.k-preview');
    const input = win.locator('.wv-url input');
    // reload on save off: the page's reports are files in the project
    await js(page, `SVP.live=false`);
    // the live channel counter: the ids Nova's own page fetches
    await js(page, `(()=>{const of=window.fetch;window.__chMax=-1;window.fetch=function(u,o){try{const id=new Headers(o&&o.headers).get('Tauri-Channel-Id');if(id!=null)window.__chMax=Math.max(window.__chMax,+id);}catch(e){}return of.apply(this,arguments);};})()`);
    // a terminal floods (batches well over 8 KB) for 15 s; once Nova has fetched some, the page starts at that id
    await js(page, `createTerm({cwd:${JSON.stringify(beta)},x:20,y:20,w:520,h:260,run:'node flood.mjs 15000'})`);
    await expect.poll(() => js<number>(page, 'window.__chMax'), { timeout: 30_000 }).toBeGreaterThanOrEqual(0);
    const hint = await js<number>(page, 'window.__chMax');
    fs.writeFileSync(path.join(beta, 'hint.json'), JSON.stringify({ id: hint }));
    await input.fill(`localhost:${port}/thief.html`);
    await input.press('Enter');
    const report = path.join(beta, 'probe-report-thief.json');
    await expect.poll(() => fs.existsSync(report), { timeout: 40_000 }).toBe(true);
    const r = JSON.parse(fs.readFileSync(report, 'utf8'));
    console.log('[thief]', JSON.stringify(r), 'live id at start', hint, 'at end', await js(page, 'window.__chMax'));
    // WebView2 put Tauri's internals (with the invoke key) into the frame: the attack was possible to try
    expect(r.internals).toBe('object');
    expect(r.from).toBe(hint);
    expect(r.tried).toBeGreaterThan(0);
    expect(r.stolen).toBe(0);
    // Nova's own page kept fetching past where the page started, and the terminal got everything
    expect(await js<number>(page, 'window.__chMax')).toBeGreaterThan(hint);
    await expect.poll(() => js(page, `ckLines(tiles.filter(t=>t.kind==='term').pop(),20).join(' | ')`), { timeout: 30_000 }).toMatch(/flood done \d+/);
    const done = await js<string>(page, `ckLines(tiles.filter(t=>t.kind==='term').pop(),20).join(' | ')`);
    const total = Number(/flood done (\d+)/.exec(done)![1]);
    expect(done).toContain('x'.repeat(150) + ' ' + (total - 1));
    await js(page, `closeTile(tiles.filter(t=>t.kind==='term').pop())`);
    await input.fill(`localhost:${port}/`);
    await input.press('Enter');
  });

  test('Restart with --host, Restart and Stop', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    const started = () => lines(path.join(beta, 'started.log'));
    expect(started()).toEqual([String(port)]);
    const win = page.locator('section.tile.k-preview');
    await win.locator('[data-wvt=phone]').click();
    await win.locator('.wv-sb [data-sv=host]').click();
    await expect.poll(() => started().length, { timeout: 30_000 }).toBe(2);
    expect(started()[1]).toBe(`${port} --host`);
    await expect.poll(() => server(page).then((s) => s?.st), { timeout: 20_000 }).toBe('running');
    expect((await server(page)).cmd).toBe('npm run dev -- --host');
    await win.locator('[data-wvt=server]').click();
    await win.locator('.wv-sb [data-sv=restart]').click();
    await expect.poll(() => started().length, { timeout: 30_000 }).toBe(3);
    await expect.poll(() => server(page).then((s) => s?.st), { timeout: 20_000 }).toBe('running');
    await expect.poll(() => listening(port), { timeout: 10_000 }).toBe(true);
    await win.locator('.wv-sb [data-sv=stop]').click();
    await expect.poll(() => server(page).then((s) => s?.st), { timeout: 20_000 }).toBe('stopped');
    await expect.poll(() => listening(port), { timeout: 10_000 }).toBe(false);
    await expect.poll(() => pv(page, 't.pv.down'), { timeout: 10_000 }).toBe(true);
    await expect(win.locator('.wv-over h4')).toHaveText('beta is not running');
    // Start, from the preview: its terminal runs it again
    await win.locator('.wv-over [data-wvs=start]').click();
    await expect.poll(() => server(page).then((s) => s?.st), { timeout: 30_000 }).toBe('running');
    await expect.poll(() => listening(port), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => pv(page, 't.pv.down'), { timeout: 10_000 }).toBe(false);
  });

  test('an orphan listener shows under Other ports; Kill asks first, then ends only it', async () => {
    test.setTimeout(60_000);
    const { page } = app;
    orphan = spawn(process.execPath, [path.join(root, 'alpha', 'orphan.mjs'), String(orphanPort)], { cwd: path.join(root, 'alpha'), stdio: 'ignore', windowsHide: true });
    await expect.poll(() => listening(orphanPort), { timeout: 10_000 }).toBe(true);
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
    const other = page.locator('#sv-other .sv-card');
    await expect(other).toHaveCount(1, { timeout: 15_000 });
    await expect(other).toContainText(`:${orphanPort}`);
    await expect(other).toContainText('node.exe');
    const o = await js<any>(page, `SV.ports.find(p=>p.port===${orphanPort})`);
    expect(o.pid).toBe(orphan.pid);
    expect(o.term).toBe(null);
    expect(o.top.toLowerCase()).toBe(path.join(root, 'alpha').toLowerCase());
    await other.locator('[data-sv=kill]').click();
    const dlg = page.locator('.dlg');
    await expect(dlg.locator('h3')).toHaveText(`End node.exe on port ${orphanPort}?`);
    await expect(dlg.locator('pre')).toContainText(`PID ${orphan.pid}`);
    await expect(dlg.locator('pre')).toContainText('orphan.mjs');
    await dlg.locator('button', { hasText: 'Cancel' }).click();
    await page.waitForTimeout(500);
    expect(await listening(orphanPort)).toBe(true);
    await other.locator('[data-sv=kill]').click();
    await page.locator('.dlg button', { hasText: 'End node.exe' }).click();
    await expect.poll(() => orphan!.exitCode !== null || orphan!.signalCode !== null, { timeout: 15_000 }).toBe(true);
    await expect.poll(() => listening(orphanPort)).toBe(false);
    await expect(other).toHaveCount(0, { timeout: 10_000 });
    // only it: Nova's own server still serves
    expect(await listening(port)).toBe(true);
    await page.keyboard.press('Control+Period');
  });

  test('Stop asks first for a port its terminal does not own; a Claude window owns its servers; a silent port shows stopped', async () => {
    test.setTimeout(90_000);
    const { page } = app;
    const alpha = path.join(root, 'alpha');
    const [p2, p3, p4] = [await freePort(), await freePort(), await freePort()];
    const o2 = spawn(process.execPath, [path.join(alpha, 'orphan.mjs'), String(p2)], { cwd: alpha, stdio: 'ignore', windowsHide: true });
    try {
      await expect.poll(() => listening(p2), { timeout: 10_000 }).toBe(true);
      // a terminal prints p2's address and ignores Ctrl+C; p2 belongs to a process outside Nova
      await js(page, `createTerm({cwd:${JSON.stringify(alpha)},x:30,y:30,w:480,h:220,run:'node stubborn.mjs ${p2}'})`);
      // a terminal prints p3's address, but nothing listens there
      await js(page, `createTerm({cwd:${JSON.stringify(alpha)},x:60,y:60,w:480,h:220,run:'node stubborn.mjs ${p3}'})`);
      // a Claude window whose own shell runs a listener on p4
      await js(page, `openAgent(${JSON.stringify(alpha)},{cmd:'node orphan.mjs ${p4}'})`);
      await expect.poll(() => listening(p4), { timeout: 20_000 }).toBe(true);
      await page.keyboard.press('Control+Period');
      await page.locator('#ck-panel [data-ck=tab][data-v=servers]').click();
      const find = (pp: number) => js<any>(page, `(()=>{const s=svState(),x=s.servers.find(v=>v.port===${pp});return x?{st:x.st,agent:!!x.agent,gone:!!x.gone,term:x.p?.term??null,other:s.other.some(v=>v.port===${pp})}:{none:true,other:s.other.some(v=>v.port===${pp})}})()`);
      await expect.poll(() => find(p4), { timeout: 15_000 }).toMatchObject({ st: 'running', agent: true, other: false });
      await expect.poll(() => find(p3), { timeout: 15_000 }).toMatchObject({ st: 'stopped', gone: true });
      await expect.poll(() => find(p2), { timeout: 15_000 }).toMatchObject({ st: 'running', term: null });
      // Stop: Ctrl+C is ignored, and the port is not that terminal's: Kill asks first, naming the outside process
      await js(page, `(svStop(svState().servers.find(v=>v.port===${p2})),true)`);
      const dlg = page.locator('.dlg');
      await expect(dlg.locator('h3')).toHaveText(`End node.exe on port ${p2}?`, { timeout: 15_000 });
      await expect(dlg.locator('pre')).toContainText(`PID ${o2.pid}`);
      await dlg.locator('button', { hasText: 'Cancel' }).click();
      await page.waitForTimeout(500);
      expect(await listening(p2)).toBe(true);
      await page.keyboard.press('Control+Period');
    } finally {
      o2.kill();
      await js(page, `for(const t of tiles.filter(t=>t.kind!=='preview'&&t.cwd&&/alpha$/i.test(t.cwd)))closeTile(t)`).catch(() => {});
    }
  });

  test('the ports are not polled once nothing shows them', async () => {
    const { page } = app;
    await js(page, `for(const t of svPreviews())closeTile(t);ckPanel(false,true);svCardHide();`);
    await expect.poll(() => js(page, `!!SV.timer`), { timeout: 5000 }).toBe(false);
    await page.waitForTimeout(1000);
    const n = await js<number>(page, `SV.polls`);
    await page.waitForTimeout(4000);
    expect(await js(page, `SV.polls`)).toBe(n);
    // the rail still shows the server (from its terminal, no polling needed)
    await expect(page.locator('#deck-list .pcard.repo', { hasText: 'beta' }).locator('.sv-badge')).toHaveText(String(port));
  });
});
