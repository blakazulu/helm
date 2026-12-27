import fs from 'node:fs';
import os from 'node:os';
import type { CDPSession, Page } from '@playwright/test';
import { launchApp } from '../fixtures/app';
import { APP_EXE } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';
import { test } from '../fixtures';

/** NOVA_E2E_EXE (this run only): a ready build to measure, otherwise the debug test build. */
const EXE = process.env.NOVA_E2E_EXE || APP_EXE;

/**
 * Nova's startup in sandbox mode, measured, not checked. Run it alone on a release build
 * with the test config (the same build as perf.spec.ts):
 *
 *   $env:CARGO_TARGET_DIR = 'src-tauri\target\perf'
 *   cargo tauri build --no-bundle --config e2e/tauri.e2e.json
 *   $env:NOVA_E2E_EXE = "$PWD\src-tauri\target\perf\release\nova.exe"; cd e2e
 *   npx playwright test --project=perf perf/startup.spec.ts --workers=1
 *
 * NOVA_STARTUP_RUNS runs (3 by default), each a fresh sandbox and a fresh app:
 *
 * 1. Cold start (the first page load, no reload): `firstTerminalMs` is from the moment the
 *    test starts nova.exe to the page's own `first terminal ready` mark (the log ring's
 *    Date.now() at the shell's first output, so no polling delay is in it). Also the page's
 *    navigation timing, its `boot` mark, and its long tasks and long animation frames
 *    (buffered, so they cover the start).
 *    `firstTextMs` is when the terminal first shows a line of text (polled every 20 ms).
 *    The long animation frames list their scripts (what started them, compile, forced layout).
 * 2. Page start (a reload in the running app, CDP `Performance` on before it):
 *    `scriptMsWarmReload` is CDP `ScriptDuration` from the reload to the first terminal's first output,
 *    with `TaskDuration` and the other durations beside it. CDP only counts while it is on,
 *    so the cold load cannot be measured this way. The reload is the same page and work, but
 *    warm: V8 reuses the code it compiled on the first load, so its script time is far lower
 *    than a cold start's (read the cold long frames for that).
 *
 * Medians print to the console; every run goes to startup.json in the test's output folder.
 * A number that cannot be read is null with a reason.
 */

type Startup = { t: number; ms: number; script?: number } | null;

const median = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** The page's startup marks from its log ring (`phase` in page/script/010-log.js), or null while the page loads. */
const marks = (page: Page) =>
  page
    .evaluate(() => {
      const pick = (e: any) => (e ? { t: e.t as number, ms: e.data?.ms as number, script: e.data?.script as number | undefined } : null);
      const es = (globalThis as any).eval('log').entries().filter((e: any) => e.area === 'startup');
      return { boot: pick(es.find((e: any) => e.msg === 'boot')), first: pick(es.find((e: any) => e.msg === 'first terminal ready')) };
    })
    .catch(() => null);

async function untilFirst(page: Page, after: number, ms = 60_000): Promise<{ boot: Startup; first: Startup }> {
  const end = Date.now() + ms;
  for (;;) {
    const m = await marks(page);
    if (m?.first && m.first.t >= after) return m;
    if (Date.now() > end) throw new Error('Timed out waiting for the first terminal');
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The page's navigation entry once the load event ended. */
async function navigation(page: Page) {
  const end = Date.now() + 30_000;
  for (;;) {
    const n = await page
      .evaluate(() => {
        const e = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        return e ? { dcl: e.domContentLoadedEventEnd, load: e.loadEventEnd, origin: performance.timeOrigin } : null;
      })
      .catch(() => null);
    if (n && n.load > 0) return { domContentLoadedMs: Math.round(n.dcl), loadMs: Math.round(n.load), timeOrigin: n.origin };
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Long tasks and long animation frames since the page started (buffered entries), up to `untilMs` page time. */
const longWork = (page: Page, untilMs: number) =>
  page.evaluate(async (untilMs) => {
    const read = (type: string) =>
      new Promise<any[] | string>((res) => {
        if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return res(`${type} entries are not supported`);
        const o = new PerformanceObserver((l) => {
          o.disconnect();
          res(l.getEntries() as any[]);
        });
        o.observe({ type, buffered: true });
        setTimeout(() => {
          o.disconnect();
          res([]);
        }, 500);
      });
    const lt = await read('longtask');
    const lf = await read('long-animation-frame');
    const before = (es: any[]) => es.filter((e) => e.startTime < untilMs);
    const r = Math.round;
    return {
      longTasks:
        typeof lt === 'string'
          ? { value: null, reason: lt }
          : (() => {
              const b = before(lt);
              return {
                count: b.length,
                totalMs: r(b.reduce((s, e) => s + e.duration, 0)),
                maxMs: r(Math.max(0, ...b.map((e) => e.duration))),
                at: b.map((e) => ({ startMs: r(e.startTime), ms: r(e.duration) })),
              };
            })(),
      longFrames:
        typeof lf === 'string'
          ? { value: null, reason: lf }
          : (() => {
              const b = before(lf);
              const sum = (es: any[]) => es.reduce((s: number, x: any) => s + x.duration, 0);
              return {
                count: b.length,
                totalMs: r(sum(b)),
                scriptMs: r(sum(b.flatMap((e) => e.scripts ?? []))),
                blockingMs: r(b.reduce((s, e) => s + (e.blockingDuration ?? 0), 0)),
                // each frame's scripts of 10 ms or more: what started them and the function (names only)
                at: b.map((e) => ({
                  startMs: r(e.startTime),
                  ms: r(e.duration),
                  scriptMs: r(sum(e.scripts ?? [])),
                  scripts: (e.scripts ?? [])
                    .filter((s: any) => s.duration >= 10)
                    .map((s: any) => ({
                      invoker: s.invokerType + (s.invoker && !/^https?:/.test(s.invoker) ? ' ' + s.invoker : ''),
                      fn: s.sourceFunctionName || '',
                      startMs: r(s.startTime),
                      ms: r(s.duration),
                      compileMs: s.executionStart ? r(s.executionStart - s.startTime) : null,
                      layoutMs: r(s.forcedStyleAndLayoutDuration ?? 0),
                    })),
                })),
              };
            })(),
    };
  }, untilMs);

const metrics = async (cdp: CDPSession) =>
  Object.fromEntries(((await cdp.send('Performance.getMetrics')).metrics as { name: string; value: number }[]).map((m) => [m.name, m.value]));

/** Seconds of a CDP duration metric between two reads, in ms; a reset across the reload (after < before) counts from 0. */
function cdpMs(before: Record<string, number>, after: Record<string, number>, name: string) {
  if (typeof after[name] !== 'number') return { value: null, reason: `CDP Performance.getMetrics has no ${name}` };
  const b = before[name] ?? 0;
  const s = after[name] >= b ? after[name] - b : after[name];
  return { value: Math.round(s * 1000), reset: after[name] < b };
}

test.describe('startup', { tag: '@perf' }, () => {
  test('cold start to the first terminal, and the page script at start', async ({}, info) => {
    const runs = Number(process.env.NOVA_STARTUP_RUNS || 3);
    const result: Record<string, any> = {
      date: new Date().toISOString(),
      exe: EXE,
      cores: os.cpus().length,
      cpu: os.cpus()[0]?.model,
      runs: [] as any[],
    };
    try {
      for (let i = 0; i < runs; i++) {
        const root = makeSandbox();
        const run: Record<string, any> = { run: i + 1 };
        result.runs.push(run);
        const t0 = Date.now();
        const { app, stop } = await launchApp(root, {}, [], EXE, false);
        try {
          const { page } = app;
          // 1. cold start
          const cold = await untilFirst(page, t0);
          run.firstTerminalMs = cold.first!.t - t0;
          // the first output is often only the console's control codes: also when a line of text shows (polled)
          const hasText = () =>
            page
              .evaluate(() => {
                const t = (globalThis as any).eval('tiles').find((t: any) => t.term);
                const b = t?.term.buffer.active;
                if (!b) return false;
                for (let y = 0; y < b.length; y++) if (b.getLine(y)?.translateToString(true).trim()) return true;
                return false;
              })
              .catch(() => false);
          const textAtFirstOutput = await hasText();
          while (!(await hasText()) && Date.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 20));
          run.firstTextMs = Date.now() - t0;
          const nav = await navigation(page);
          run.cold = {
            processToNavigationStartMs: nav ? Math.round(nav.timeOrigin - t0) : null,
            navigation: nav ? { domContentLoadedMs: nav.domContentLoadedMs, loadMs: nav.loadMs } : null,
            bootMs: cold.boot?.ms ?? null,
            bootScriptMs: cold.boot?.script ?? null,
            firstTerminalPageMs: cold.first!.ms,
            textAtFirstOutput,
            ...(await longWork(page, cold.first!.ms)),
          };
          run.navigationMs = run.cold.navigation?.domContentLoadedMs ?? null;

          // 2. page start: CDP Performance on, then a reload, read at the first terminal's first output
          await page.waitForTimeout(5_000); // the cold start's follow-up work (Nova AI, hooks, sampling) settles
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Performance.enable');
          const before = await metrics(cdp);
          const t1 = Date.now();
          await page.reload({ waitUntil: 'commit' });
          const warm = await untilFirst(page, t1);
          const after = await metrics(cdp);
          const wnav = await navigation(page);
          const durations = Object.fromEntries(
            Object.keys(after)
              .filter((k) => k.endsWith('Duration'))
              .map((k) => [k, cdpMs(before, after, k)]),
          );
          const script = cdpMs(before, after, 'ScriptDuration');
          run.scriptMsWarmReload = script.value;
          run.scriptMsWarmReloadReason = 'reason' in script ? script.reason : undefined;
          run.reload = {
            firstTerminalMs: warm.first!.t - t1,
            firstTerminalPageMs: warm.first!.ms,
            navigation: wnav ? { domContentLoadedMs: wnav.domContentLoadedMs, loadMs: wnav.loadMs } : null,
            bootMs: warm.boot?.ms ?? null,
            bootScriptMs: warm.boot?.script ?? null,
            cdpMs: durations,
            cdpRaw: { before, after },
          };
          await cdp.detach().catch(() => {});
        } finally {
          await stop();
          await removeSandbox(root);
        }
        console.log(
          `run ${i + 1}: firstTerminalMs ${run.firstTerminalMs}, firstTextMs ${run.firstTextMs}, scriptMsWarmReload ${run.scriptMsWarmReload}, navigationMs ${run.navigationMs}, ` +
            `cold boot script ${run.cold?.bootScriptMs}, cold long frames' script ${run.cold?.longFrames?.scriptMs}`,
        );
      }
    } finally {
      const rs = result.runs as any[];
      const at = (f: (r: any) => number | null | undefined) => median(rs.map((r) => f(r) ?? null));
      result.medians = {
        firstTerminalMs: at((r) => r.firstTerminalMs),
        firstTextMs: at((r) => r.firstTextMs),
        scriptMsWarmReload: at((r) => r.scriptMsWarmReload),
        navigationMs: at((r) => r.navigationMs),
        coldFirstTerminalPageMs: at((r) => r.cold?.firstTerminalPageMs),
        coldBootScriptMs: at((r) => r.cold?.bootScriptMs),
        coldLoadMs: at((r) => r.cold?.navigation?.loadMs),
        coldBootMs: at((r) => r.cold?.bootMs),
        coldProcessToNavigationStartMs: at((r) => r.cold?.processToNavigationStartMs),
        coldLongTasksMs: at((r) => r.cold?.longTasks?.totalMs),
        coldLongFramesScriptMs: at((r) => r.cold?.longFrames?.scriptMs),
        reloadFirstTerminalMs: at((r) => r.reload?.firstTerminalMs),
        reloadTaskMs: at((r) => r.reload?.cdpMs?.TaskDuration?.value),
        reloadDomContentLoadedMs: at((r) => r.reload?.navigation?.domContentLoadedMs),
        reloadLoadMs: at((r) => r.reload?.navigation?.loadMs),
      };
      console.log(JSON.stringify(result.medians, null, 2));
      fs.writeFileSync(info.outputPath('startup.json'), JSON.stringify(result, null, 2));
    }
  });
});
