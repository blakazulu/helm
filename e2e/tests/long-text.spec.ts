import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Long names stay inside: a scheduled job, a process or a port holder whose command or path is hundreds of
 * characters long (and has no spaces to break at) still gets a question whose text wraps or scrolls inside the
 * dialog, and whose buttons stay inside it. Toasts wrap too. The dialogs are opened straight from their functions
 * with made-up data, so nothing here runs or ends anything.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

const SEG = 'C:\\Users\\someone\\AppData\\Local\\Programs\\a-very-long-folder-name-without-any-spaces-at-all';
const LONG = (SEG + '\\').repeat(5).slice(0, 400) + 'run.cmd';
const NOSPACE = 'x'.repeat(380) + '.exe';

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.some(t=>t.kind===\'term\'&&t.state!==\'dead\')'), { timeout: 30_000 }).toBe(true);
}

/** The open dialog contains its title, text and every button; then Cancel (or Keep it) closes it. */
async function inside(page: Page, what: string) {
  const dlg = page.locator('.dlg.on');
  await expect(dlg, what).toHaveCount(1);
  const g = await dlg.evaluate((d) => {
    const r = d.getBoundingClientRect();
    const parts = [...d.querySelectorAll('h3,p,pre,.acts,.acts button')].map((e) => {
      const q = e.getBoundingClientRect();
      return { tag: e.tagName + '.' + e.className, l: q.left, t: q.top, r: q.right, b: q.bottom };
    });
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, vw: innerWidth, vh: innerHeight, parts, sw: d.scrollWidth, cw: d.clientWidth };
  });
  expect(g.w, what).toBeLessThanOrEqual(600);
  expect(g.l, what).toBeGreaterThanOrEqual(0);
  expect(g.r, what).toBeLessThanOrEqual(g.vw);
  expect(g.t, what).toBeGreaterThanOrEqual(0);
  expect(g.b, what).toBeLessThanOrEqual(g.vh);
  expect(g.sw, what).toBeLessThanOrEqual(g.cw + 1);
  for (const p of g.parts) {
    expect(p.l, `${what} ${p.tag}`).toBeGreaterThanOrEqual(g.l - 0.5);
    expect(p.r, `${what} ${p.tag}`).toBeLessThanOrEqual(g.r + 0.5);
    expect(p.t, `${what} ${p.tag}`).toBeGreaterThanOrEqual(g.t - 0.5);
    expect(p.b, `${what} ${p.tag}`).toBeLessThanOrEqual(g.b + 0.5);
  }
  await dlg.locator('.acts button').first().click();
  await expect(page.locator('.dlg')).toHaveCount(0);
}

bodies.push(['a job, a process and a port holder with a 400-character path or a name with no spaces: the dialog holds its buttons', async (page, errors) => {
  await ready(page);
  for (const cmd of [LONG, NOSPACE]) {
    // Scheduled jobs > Run now
    await js(page, `JB.data={...(JB.data||{}),list:[{id:'long-job',name:${JSON.stringify(cmd.slice(-60))},command:${JSON.stringify(cmd)},sched:'Daily at 09:00',enabled:true}]};jbRun('long-job');0`);
    await inside(page, 'run now ' + cmd.length);
    // Machine > End process
    await js(page, `MC.procs={...(MC.procs||{}),list:[{pid:424242,name:${JSON.stringify(cmd)},vram:0,ram:1048576,sys:false}]};mcKill(424242);0`);
    await inside(page, 'end process ' + cmd.length);
    // Servers > Other ports > Kill
    await js(page, `svKill({p:{name:${JSON.stringify(cmd)},port:43210,pid:424242,cmd:${JSON.stringify(cmd + ' --serve ' + cmd)},cwd:${JSON.stringify(cmd)},started:0}});0`);
    await inside(page, 'kill port ' + cmd.length);
    // any question with a long title and body
    await js(page, `askChoice('Move '+${JSON.stringify(cmd)}+' to the Recycle Bin?',${JSON.stringify(cmd)},[['cancel','Cancel'],['del','Delete '+${JSON.stringify(cmd)},true]]);0`);
    await inside(page, 'delete ' + cmd.length);
  }
  // a toast with a long path wraps inside the board
  await js(page, `toast('Could not open: '+${JSON.stringify(NOSPACE)},4000)`);
  const t = await js<{ r: number; l: number; sr: number; sl: number; sw: number; cw: number }>(
    page,
    "(e=>{const r=e.getBoundingClientRect(),s=e.parentElement.getBoundingClientRect();return{r:r.right,l:r.left,sr:s.right,sl:s.left,sw:e.scrollWidth,cw:e.clientWidth};})([...document.querySelectorAll('.toast')].pop())",
  );
  expect(t.r).toBeLessThanOrEqual(t.sr);
  expect(t.l).toBeGreaterThanOrEqual(t.sl);
  expect(t.sw).toBeLessThanOrEqual(t.cw + 1);
  expect(errors).toEqual([]);
}]);

test.describe('long text (app)', { tag: ['@app', '@dialogs'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('long text (demo)', { tag: ['@demo', '@dialogs'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
