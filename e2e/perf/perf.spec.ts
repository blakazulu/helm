import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { launchApp } from '../fixtures/app';
import { APP_EXE } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';
import { expect, test } from '../fixtures';

/** HELM_E2E_EXE (this run only): a ready build to measure, otherwise the debug test build. */
const EXE = process.env.HELM_E2E_EXE || APP_EXE;

/**
 * Helm's performance in sandbox mode, measured, not checked: `npm run e2e:perf`.
 * For real numbers run it on a release build with the test config:
 *
 *   $env:CARGO_TARGET_DIR = 'src-tauri\target\perf'
 *   cargo tauri build --no-bundle --config e2e/tauri.e2e.json
 *   $env:HELM_E2E_EXE = "$PWD\src-tauri\target\perf\release\helm.exe"; cd e2e; npm run e2e:perf
 *
 * 1. Idle: 3 PowerShell terminals, 5 git projects in the sidebar and Nova shown
 *    at rest (it starts hidden under automation, so the test shows it), then the
 *    CPU time of Helm's whole process tree (helm.exe, WebView2, shells) over
 *    HELM_PERF_IDLE_S seconds (120 by default). Nova must draw through the
 *    window (its frames are counted), so its cost is in the number; it is
 *    hidden again before the burst.
 * 2. Memory: private bytes of helm.exe, its WebView2 processes and the shells.
 * 3. A burst: 50,000 lines printed in one terminal. Time until the prompt is
 *    back, page long tasks (over 50 ms) and the longest gap between frames.
 *
 * The results print to the console and go to perf.json in the test's output folder.
 * `npm run e2e:perf` also runs startup.spec.ts (startup times); run one alone with
 * `npx playwright test --project=perf perf/perf.spec.ts` (or perf/startup.spec.ts).
 *
 * Switches (environment variables, for one run): HELM_PERF_IDLE_S (idle seconds), HELM_PERF_NOVA=0 (Nova hidden), HELM_PERF_NOVA_SIZE (her
 * size in px), HELM_PERF_PROFILE=1 (a CPU profile of the page's main thread over the idle window, `idle.cpuprofile`, and the running
 * animations in perf.json), and the ablations HELM_PERF_LITE=1 (Reduce effects), HELM_PERF_NOBLINK=1 (cursor blink off), HELM_PERF_NOANIM=1
 * (every CSS animation paused) and HELM_PERF_FLOWSTEPS=N (the links' flow in N steps). perf.json splits the CPU by process type (the GPU
 * process is not in a page profile).
 */

type Proc = { pid: number; ppid: number; name: string; cpu100ns: number; privBytes: number; kind: string };

function processes(): Proc[] {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)|$([uint64]$_.KernelModeTime + [uint64]$_.UserModeTime)|$($_.PrivatePageCount)|$($_.CommandLine)" }',
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [pid, ppid, name, cpu, priv, ...cmd] = l.split('|');
      // WebView2's helpers say what they are on the command line (--type=gpu-process, renderer, utility ...)
      const kind = cmd.join('|').match(/--type=([\w-]+)/)?.[1] ?? 'browser';
      return { pid: +pid, ppid: +ppid, name, cpu100ns: +cpu, privBytes: +priv, kind };
    });
}

/** helm.exe and everything below it, by parent ids. */
function tree(appPid: number): Proc[] {
  const all = processes();
  const root = all.find((p) => p.pid === appPid);
  if (!root) return [];
  const found = [root];
  for (let i = 0; i < found.length; i++)
    for (const p of all) if (p.ppid === found[i].pid && !found.some((f) => f.pid === p.pid)) found.push(p);
  return found;
}

const group = (p: Proc) =>
  /^helm\.exe$/i.test(p.name) ? 'helm' : /^msedgewebview2\.exe$/i.test(p.name) ? 'webview2' : 'shells';

function summarize(procs: Proc[]) {
  const g: Record<string, { count: number; privMB: number; cpu100ns: number }> = {};
  for (const p of procs) {
    const k = group(p);
    g[k] ??= { count: 0, privMB: 0, cpu100ns: 0 };
    g[k].count++;
    g[k].privMB += p.privBytes / 2 ** 20;
    g[k].cpu100ns += p.cpu100ns;
  }
  return g;
}

/** CPU used between two snapshots of the tree (processes in both), as percent of one core. */
function cpuPercent(a: Proc[], b: Proc[], seconds: number) {
  const byGroup: Record<string, number> = {};
  let total = 0;
  for (const p of b) {
    const before = a.find((q) => q.pid === p.pid)?.cpu100ns ?? 0; // new process: all of its time
    const used = Math.max(0, p.cpu100ns - before) / 1e7;
    byGroup[group(p)] = (byGroup[group(p)] ?? 0) + used;
    const k = group(p) === 'webview2' ? `webview2 ${p.kind}` : group(p);
    byGroup[k] = (byGroup[k] ?? 0) + used;
    total += used;
  }
  const pct = (s: number) => +((s / seconds) * 100).toFixed(2);
  return {
    oneCorePercent: pct(total),
    allCoresPercent: +((total / seconds / os.cpus().length) * 100).toFixed(3),
    byGroupOneCorePercent: Object.fromEntries(Object.entries(byGroup).map(([k, v]) => [k, pct(v)])),
  };
}

const termCount = (page: Page) =>
  page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term).length as number);
const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '');
    return out.join('\n');
  }, i);

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' };
function addProject(root: string, name: string) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(dir, 'src', `f${i}.js`), `export const n = ${i};\n`);
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${name}\n`);
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'pipe', windowsHide: true, env: GIT_ENV });
  git('init', '--quiet', '--initial-branch=main');
  git('-c', 'user.name=Helm E2E', '-c', 'user.email=e2e@helm.invalid', '-c', 'commit.gpgsign=false', 'add', '-A');
  git('-c', 'user.name=Helm E2E', '-c', 'user.email=e2e@helm.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-m', 'first');
  fs.writeFileSync(path.join(dir, 'src', 'f0.js'), 'export const n = 100;\n'); // one change to show
}

test('idle CPU, memory and a 50,000-line burst', { tag: '@perf' }, async ({}, info) => {
  const idleS = Number(process.env.HELM_PERF_IDLE_S || 120);
  const novaOn = process.env.HELM_PERF_NOVA !== '0';
  /** HELM_PERF_NOVA_SIZE: Nova's size in px (the board may fit her smaller); default 480 px */
  const novaSize = Number(process.env.HELM_PERF_NOVA_SIZE || 0);
  /** HELM_PERF_PROFILE=1: a CPU profile of the page's main thread over the idle window, and the animations running */
  const profile = process.env.HELM_PERF_PROFILE === '1';
  const root = makeSandbox(); // alpha and beta (git), notes
  for (const n of ['gamma', 'delta', 'epsilon']) addProject(root, n); // 5 git projects in all
  const { app, stop } = await launchApp(root, {}, [], EXE);
  const result: Record<string, unknown> = {
    date: new Date().toISOString(),
    exe: EXE,
    ablation: { lite: process.env.HELM_PERF_LITE === '1', noBlink: process.env.HELM_PERF_NOBLINK === '1', novaSize, profile },
    cores: os.cpus().length,
    cpu: os.cpus()[0]?.model,
  };
  try {
    const { page } = app;
    await expect.poll(() => termCount(page), { timeout: 30_000 }).toBe(1);
    for (const x of [80, 640])
      await page.evaluate(([cwd, x]) => (globalThis as any).eval('createTerm')({ cwd, x, y: 420, w: 520, h: 300 }), [root, x] as const);
    await expect.poll(() => termCount(page)).toBe(3);
    for (let i = 0; i < 3; i++) await expect.poll(() => termText(page, i), { timeout: 30_000 }).toContain(root);
    for (const n of ['alpha', 'beta', 'gamma', 'delta', 'epsilon'])
      await expect(page.locator(`#tree .row[data-path="${path.join(root, n).replace(/\\/g, '\\\\')}"]`)).toBeVisible();

    // Nova at rest on the board (past the automation gate, as the user has it)
    const ev = <T = unknown>(e: string) => page.evaluate((x) => (globalThis as any).eval(x), e) as Promise<T>;
    await expect.poll(() => ev<boolean>('typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    // HELM_PERF_NOVA=0: the same idle run with Nova hidden, to see what she costs
    if (novaOn) {
      await ev("SET.nova=true;novaShow(true);novaSetState('resting');true");
      await expect(page.locator('#nova')).toBeVisible();
      if (novaSize) await ev(`NOVA.size=NOVA.want=NOVA.ease=${novaSize};novaClampAll();true`);
    }

    // 1. idle, after half a minute to settle
    await page.waitForTimeout(30_000);
    if (novaOn) {
      expect(await ev<boolean>('document.hasFocus()&&!document.hidden'), 'Nova at rest draws only while Helm has the focus').toBe(true);
      await expect.poll(() => ev<boolean>('novaResting()')).toBe(true);
    }
    // ablations: HELM_PERF_LITE=1 turns Settings' Reduce effects on (no backdrop blur); HELM_PERF_NOBLINK=1 stops the terminals' cursor blink
    if (process.env.HELM_PERF_LITE === '1') await ev('SET.lite=true;applySettings(true);true');
    if (process.env.HELM_PERF_NOBLINK === '1')
      await ev("tiles.filter(t=>t.term).forEach(t=>{t.term.options.cursorBlink=false});true");
    // HELM_PERF_NOANIM=1: every running CSS animation paused (the flowing links), to see what they cost under the glass
    if (process.env.HELM_PERF_NOANIM === '1') await ev('document.getAnimations().forEach(a=>a.pause());true');
    // HELM_PERF_FLOWSTEPS=N: the links' flow in N steps a cycle instead of smooth (N=14 is 10 frames a second), to see what the blur under the glass costs
    if (process.env.HELM_PERF_FLOWSTEPS)
      await ev(`document.head.insertAdjacentHTML('beforeend','<style>svg.links path{animation-timing-function:steps(${Number(process.env.HELM_PERF_FLOWSTEPS)})!important}</style>');true`);
    const n0 = await ev<number>('NOVA.frames');
    const novaCur = novaOn ? await ev<number>('NOVA.cur') : 0; // the size she really has (the board may fit her smaller)
    // what is animating during the window, by kind, name, iterations, duration and element
    const animations = await page.evaluate(() => {
      const doc = (globalThis as any).document;
      const counts: Record<string, number> = {};
      for (const a of doc.getAnimations()) {
        if (a.playState !== 'running') continue;
        const timing = a.effect?.getTiming?.() ?? {};
        const el = a.effect?.target;
        const kind = a.constructor.name === 'CSSAnimation' ? 'css-animation' : a.constructor.name === 'CSSTransition' ? 'css-transition' : 'web';
        const cls = typeof el?.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
        const target = el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls : '';
        const key = [kind, a.animationName ?? '', String(timing.iterations ?? ''), String(timing.duration ?? ''), target].join(' ');
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return counts;
    });
    const cdp = profile ? await page.context().newCDPSession(page) : undefined;
    if (cdp) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
      await cdp.send('Profiler.start');
    }
    const a = tree(app.pid);
    const t0 = Date.now();
    await page.waitForTimeout(idleS * 1000);
    const b = tree(app.pid);
    const secs = (Date.now() - t0) / 1000;
    if (cdp) {
      const { profile: cpuProfile } = await cdp.send('Profiler.stop');
      fs.writeFileSync(info.outputPath('idle.cpuprofile'), JSON.stringify(cpuProfile));
    }
    const novaFrames = (await ev<number>('NOVA.frames')) - n0;
    result.idle = {
      seconds: +secs.toFixed(1),
      terminals: 3,
      projects: 5,
      nova: { shown: novaOn, size: novaCur, frames: novaFrames, fps: +(novaFrames / secs).toFixed(1) },
      ...cpuPercent(a, b, secs),
      animations,
    };
    if (novaOn) {
      // Nova drew all through the window (about 30 frames a second at rest), so its cost is in the number
      expect(novaFrames).toBeGreaterThan(secs * 10);
      await ev('novaShow(false);true');
      await expect(page.locator('#nova')).toBeHidden();
    }

    // 2. memory (private bytes)
    const mem = summarize(b);
    result.memoryPrivateMB = Object.fromEntries(
      Object.entries(mem).map(([k, v]) => [k, { processes: v.count, MB: +v.privMB.toFixed(1) }]),
    );

    // 3. burst: 50,000 lines in the first terminal
    await page.evaluate(() => {
      const w = window as any;
      w.__perf = { long: [] as number[], maxGap: 0, last: performance.now(), on: true };
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.__perf.long.push(Math.round(e.duration));
      }).observe({ type: 'longtask' });
      const tick = () => {
        const now = performance.now();
        w.__perf.maxGap = Math.max(w.__perf.maxGap, now - w.__perf.last);
        w.__perf.last = now;
        if (w.__perf.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term)[0].term.focus());
    const c = tree(app.pid);
    await page.keyboard.type('1..50000 | ForEach-Object { "burst line $_" }; "burst-done"');
    const s0 = Date.now();
    await page.keyboard.press('Enter');
    await expect.poll(() => termText(page, 0), { timeout: 5 * 60_000, intervals: [100] }).toMatch(/^burst-done\s*$/m);
    const burstMs = Date.now() - s0;
    const d = tree(app.pid);
    const perf = await page.evaluate(() => {
      const w = window as any;
      w.__perf.on = false;
      return { long: w.__perf.long as number[], maxGap: Math.round(w.__perf.maxGap) };
    });
    result.burst = {
      lines: 50_000,
      msUntilDone: burstMs,
      longTasks: perf.long.length,
      longestTaskMs: perf.long.length ? Math.max(...perf.long) : 0,
      longTasksOver200ms: perf.long.filter((x) => x > 200).length,
      longestFrameGapMs: perf.maxGap,
      cpuDuring: cpuPercent(c, d, burstMs / 1000),
    };
  } finally {
    console.log(JSON.stringify(result, null, 2));
    fs.writeFileSync(info.outputPath('perf.json'), JSON.stringify(result, null, 2));
    await stop();
    await removeSandbox(root);
  }
});
