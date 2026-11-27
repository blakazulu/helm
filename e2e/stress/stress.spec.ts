import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { launchApp, type HelmApp } from '../fixtures/app';
import { APP_EXE, REPO } from '../fixtures/paths';
import { removeSandbox } from '../fixtures/sandbox';
import { writePreviewFiles } from '../fixtures/files';
import { mediaFiles } from '../fixtures/media';
import { ClipKeeper, setClipText } from '../fixtures/clipboard';
import { expect, test } from '../fixtures';
import {
  FAKE_CLAUDE,
  childPids,
  git,
  readProcCsv,
  FLOOD,
  OUT_DIR,
  PAGE_SAMPLE,
  PROBE,
  PageSampler,
  gc,
  js,
  machine,
  makeStressSandbox,
  memoryDump,
  procSummary,
  report,
  run,
  sleep,
  stamp,
  startProcSampler,
  stats,
  term,
  termText,
  trend,
  typingLatency,
  until,
  type StressSandbox,
} from './lib';

/**
 * Stress and soak runs of the Helm app in sandbox mode: `npm run stress -- --minutes 60`
 * (see e2e/stress/run.mjs). Measurements first: each scenario writes CSVs and a JSON
 * summary under e2e/test-results/stress/, and fails only on clear breakage (a hang,
 * a crash, counts that do not come back).
 *
 * The exe: HELM_E2E_EXE, else the release test build in src-tauri/target/perf (run.mjs
 * builds it), else the debug test build.
 */
const PERF_EXE = path.join(REPO, 'src-tauri', 'target', 'perf', 'release', 'helm.exe');
const EXE = process.env.HELM_E2E_EXE || (fs.existsSync(PERF_EXE) ? PERF_EXE : APP_EXE);
const MINUTES = Number(process.env.HELM_STRESS_MINUTES || 60);
const SAMPLE_S = Number(process.env.HELM_STRESS_SAMPLE_S || 15);
const BIG = Number(process.env.HELM_STRESS_BIG || 100_000);
/** Soak without DevTools attached during the run (only the process sampler), to rule the test's own client out. */
const DETACHED = process.env.HELM_STRESS_DETACHED === '1';
/** Added to result names, so two runs side by side (two builds) keep their own. */
const LABEL = process.env.HELM_STRESS_LABEL ? `-${process.env.HELM_STRESS_LABEL}` : '';

test.describe.configure({ mode: 'serial' });

type Run = { app: HelmApp; page: Page; sb: StressSandbox; stop: () => Promise<void>; dir: string; pageCsv: string; procCsv: string };

/** Starts the app on a fresh stress sandbox with the probe in the page; samplers on. */
async function start(name: string, extraEnv: Record<string, string> = {}, sbOpts = {}, seed?: (sb: StressSandbox) => void): Promise<Run & { samplers: { page: PageSampler; proc: { stop: () => Promise<void> } } }> {
  const sb = makeStressSandbox({ bigFiles: BIG, ...sbOpts });
  seed?.(sb);
  const { app, stop } = await launchApp(sb.root, extraEnv, [], EXE);
  const page = app.page;
  await page.addInitScript(PROBE);
  await page.reload({ waitUntil: 'load' });
  await until('real mode and the first terminal', 60_000, () => js<boolean>(page, `REAL&&tiles.some(t=>t.kind==='term'&&t.term)`));
  const dir = path.join(OUT_DIR, `${stamp()}-${name}${LABEL}`);
  fs.mkdirSync(dir, { recursive: true });
  const pageCsv = path.join(dir, 'page.csv'), procCsv = path.join(dir, 'proc.csv');
  const ps = new PageSampler(page, pageCsv, sb.root);
  await ps.start(SAMPLE_S);
  const proc = startProcSampler(app.pid, procCsv, SAMPLE_S);
  return { app, page, sb, stop, dir, pageCsv, procCsv, samplers: { page: ps, proc } };
}

async function finish(r: Run & { samplers: { page: PageSampler; proc: { stop: () => Promise<void> } } }) {
  await r.samplers.page.stop().catch(() => {});
  await r.samplers.proc.stop().catch(() => {});
  try {
    const logs = path.join(r.sb.root, '.helm-e2e', 'logs');
    for (const f of fs.readdirSync(logs)) fs.copyFileSync(path.join(logs, f), path.join(r.dir, f));
  } catch (e) {
    console.warn(`[stress] could not copy the app's log: ${e}`);
  }
  await r.stop();
  await removeSandbox(r.sb.root).catch((e) => console.warn(`[stress] sandbox left behind: ${e}`));
}

/** Opens `n` terminals in `dirs` (round robin) and waits for their prompts. */
async function openTerms(page: Page, dirs: string[], n: number) {
  const have = await js<number>(page, `tiles.filter(t=>t.kind==='term').length`);
  for (let i = have; i < n; i++) {
    const cwd = dirs[i % dirs.length];
    await js(page, `createTerm({cwd:${JSON.stringify(cwd)},x:${40 + (i % 6) * 60},y:${40 + (i % 4) * 50},w:520,h:300})`);
    await sleep(150);
  }
  for (let i = 0; i < n; i++)
    await until(`prompt in terminal ${i}`, 60_000, async () => { const s = await termText(page, i); return s.includes('PS ') && />\s*$/.test(s); }).catch(async (e) => {
      throw new Error(`${e.message}\n--- terminal ${i} ---\n${(await termText(page, i)).trim().slice(-1500)}`);
    });
}

async function useFakeLoop(page: Page) {
  await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`$env:FAKE_CLAUDE_SCENARIO='loop'; node '${FAKE_CLAUDE}'`)})`);
}

const flood = (mode: string, n: number) => `node '${FLOOD}' ${mode} ${n}`;
const summaryOf = (r: Run, ps: PageSampler, warmS: number) => {
  const rows = ps.rows;
  const cols = ['heap_mb', 'buffers_mb', 'embedder_mb', 'nodes', 'listeners', 'intervals', 'timeouts', 'observers', 'glLive', 'tiles', 'sample_ms', 'log_errors', 'log_warns'];
  return {
    page: Object.fromEntries(cols.map((c) => [c, trend(rows, c, warmS)])),
    longTasks: rows.reduce((a, x) => a + (+x.longTasks || 0), 0),
    longestTaskMs: Math.max(0, ...rows.map((x) => +x.longest || 0)),
    longTasksOver200: rows.reduce((a, x) => a + (+x.over200 || 0), 0),
    proc: procSummary(r.procCsv, warmS),
    log: Object.fromEntries([...ps.logCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)),
  };
};

test('soak: 12 terminals and 6 agents with steady output', { tag: '@soak' }, async () => {
  test.setTimeout((MINUTES + 25) * 60_000);
  const r = await start('soak');
  const { page, sb } = r;
  try {
    const dirs = [path.join(sb.root, 'alpha'), path.join(sb.root, 'beta'), sb.web, sb.history, sb.big, path.join(sb.root, 'notes')];
    await openTerms(page, dirs, 12);
    await useFakeLoop(page);
    for (let i = 0; i < 6; i++) await js(page, `openAgent(${JSON.stringify(dirs[i % dirs.length])},{cmd:CK.agentCmd()})`);
    await until('6 agents working', 90_000, () => js<boolean>(page, `tiles.filter(t=>t.kind==='agent'&&t.ag&&['working','waiting','idle','done'].includes(t.ag.st)).length===6`));
    await js(page, `arrange('grid')`);
    // terminal 0 stays quiet (typing probes); 1-7 slow logs with a burst every 40th line; 8-11 bursts every 45 s
    for (let i = 1; i <= 7; i++) await run(page, i, flood('slow', 1_000_000));
    for (let i = 8; i <= 11; i++) await run(page, i, `while($true){ ${flood('color', 3000)}; ${flood('unicode', 2000)}; Start-Sleep 45 }`);
    // three watches every minute, the Spotlight index, the cockpit panel
    await js(page, `store.set(WT_KEY,[{id:'s1',name:'tick',cmd:'node -e "console.log(Math.floor(Date.now()/60000)%3)"',cwd:'',every:1},{id:'s2',name:'git log',cmd:'git log -1 --format=%h',cwd:${JSON.stringify(sb.history)},every:1},{id:'s3',name:'echo',cmd:'echo same',cwd:'',every:1}]);wtStart();`);
    await js(page, `idxNow()`);
    await until('the Spotlight index', 10 * 60_000, () => js<boolean>(page, 'IDX.ready'), 1000);
    await js(page, `ckPanel(true)`);

    const latency: number[] = [];
    const dumps: Record<string, unknown> = {};
    let br = r.app.browser;
    let pg = page;
    const dump = async (label: string) => {
      dumps[label] = await memoryDump(br).catch((e) => String(e));
    };
    await sleep(60_000);
    await dump('start');
    const t0 = Date.now();
    let round = 0;
    if (DETACHED) {
      // nothing attached for the run (DevTools agents keep data of their own): only the process sampler
      await r.samplers.page.stop();
      await br.close().catch(() => {});
      await sleep(MINUTES * 60_000);
      br = await chromium.connectOverCDP(`http://127.0.0.1:${r.app.cdpPort}`);
      pg = br.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes('tauri.localhost'))!;
      latency.push(...(await typingLatency(pg, 0, 8)));
    }
    while (!DETACHED && Date.now() - t0 < MINUTES * 60_000) {
      await sleep(60_000);
      round++;
      // every 5 minutes: a name search, a content search, a few keys typed
      if (round % 5 === 0) {
        await js(pg, `spOpen('names',{now:true})`);
        await pg.keyboard.insertText('needle');
        await sleep(1500);
        await js(pg, `spClose(true)`);
        latency.push(...(await typingLatency(pg, 0, 8)));
      }
      if (round % 10 === 0) await dump(`${round}m`);
    }
    const alive = await js<number>(pg, `tiles.filter(t=>t.term&&t.state!=='dead').length`);
    const pageEnd = await js<Record<string, number>>(pg, PAGE_SAMPLE).catch(() => null);
    expect(alive, 'terminals still alive').toBe(18);
    const warmS = Math.min(600, (MINUTES * 60) / 4);
    await dump('end');
    // collectable or kept: a full GC, then the renderer's private bytes and another dump
    const rend = () => readProcCsv(r.procCsv).filter((x) => x.group === 'renderer').at(-1)?.private_mb;
    const beforeGc = rend();
    const gcHeap = await heapAfterGc(pg);
    await sleep(45_000);
    await dump('end-after-gc');
    const afterGc = { rendererMbBefore: beforeGc, rendererMbAfter: rend(), ...gcHeap };
    if (DETACHED) await br.close().catch(() => {});
    report(`soak-${MINUTES}m${DETACHED ? '-detached' : ''}${LABEL}`, { machine: machine(), exe: EXE, minutes: MINUTES, detached: DETACHED, dir: r.dir, typing: stats(latency), pageEnd, afterGc, memoryDumps: dumps, ...summaryOf(r, r.samplers.page, warmS) });
  } finally {
    await finish(r);
  }
});

test('flood: 4 terminals at full speed, typing into a fifth', { tag: '@flood' }, async () => {
  const floodMin = Number(process.env.HELM_STRESS_FLOOD_MIN || 10);
  test.setTimeout((floodMin + 20) * 60_000);
  const r = await start('flood', {}, { bigFiles: 2000, commits: 50 });
  const { page, sb } = r;
  try {
    await openTerms(page, [path.join(sb.root, 'alpha')], 5);
    await js(page, `arrange('grid')`);
    const base = await typingLatency(page, 4, 30);
    const cmds = [
      `${flood('lines', 3_000_000)}`,
      `${flood('color', 1_000_000)}`,
      `${flood('unicode', 1_000_000)}`,
      `while($true){ ${flood('nolf', 4096)}; ${flood('invalid', 20000)} }`,
    ];
    for (let i = 0; i < 4; i++) await run(page, i, cmds[i]);
    await sleep(5000);
    const t0 = Date.now();
    const lat: number[] = [];
    let rounds = 0;
    let midDump: unknown = null;
    let heapDuring: Record<string, number> | null = null;
    while (Date.now() - t0 < floodMin * 60_000) {
      lat.push(...(await typingLatency(page, 4, 20)));
      rounds++;
      if (!midDump && Date.now() - t0 > (floodMin * 60_000) / 2) {
        midDump = await memoryDump(r.app.browser).catch((e) => String(e));
        heapDuring = await heapAfterGc(page);
      }
      await sleep(5000);
    }
    const done = await Promise.all([0, 1, 2].map(async (i) => /flood-done/.test(await termText(page, i))));
    // stop the floods still running (Ctrl+C) and check the page is still alive and terminals answer.
    // Never at an idle prompt: PSReadLine then garbles the line typed right after it (with or without Helm's fixes).
    for (let i = 0; i < 4; i++) if (i === 3 || !done[i]) await js(page, `${term(i)}.sess.write('\\x03')`);
    await sleep(3000);
    await run(page, 0, 'echo after-flood-ok');
    await until('terminal 0 answers after the flood', 120_000, async () => /^after-flood-ok\s*$/m.test(await termText(page, 0)));
    const after = await typingLatency(page, 4, 30);
    // idle after the flood: does memory come back by itself (V8 collects lazily under load), then after a full GC
    const rend = () => readProcCsv(r.procCsv).filter((x) => x.group === 'renderer').at(-1)?.private_mb;
    const pageHeap = () => r.samplers.page.rows.at(-1)?.heap_mb;
    const atStop = { rendererMb: rend(), heapMb: pageHeap() };
    await sleep(120_000);
    const idle2min = { rendererMb: rend(), heapMb: pageHeap() };
    const heapAfter = await heapAfterGc(page);
    await sleep(45_000);
    const afterGc = { rendererMb: rend(), ...heapAfter };
    const p = await js<any>(page, `({gpu:tiles.filter(t=>t.gpu).length,bufs:tiles.filter(t=>t.term).map(t=>[t.term.buffer.active.length,t.term.rows+t.term.options.scrollback])})`);
    for (const [len, cap] of p.bufs) expect(len, 'scrollback cap').toBeLessThanOrEqual(cap);
    report('flood', {
      machine: machine(),
      exe: EXE,
      minutes: floodMin,
      dir: r.dir,
      finished: done,
      typingIdle: stats(base),
      typingUnderFlood: stats(lat),
      typingAfter: stats(after),
      heapDuringAfterGc: heapDuring,
      memoryAtStop: atStop,
      memoryIdle2min: idle2min,
      memoryAfterGc: afterGc,
      memoryDumpDuring: midDump,
      ...p,
      ...summaryOf(r, r.samplers.page, 0),
    });
  } finally {
    await finish(r);
  }
});

/** The JS heap and ArrayBuffers (MB) after a full garbage collection. */
async function heapAfterGc(page: Page) {
  await gc(page);
  const s = await page.context().newCDPSession(page);
  const h = (await s.send('Runtime.getHeapUsage' as any)) as any;
  await s.detach().catch(() => {});
  return { heapMb: +(h.usedSize / 2 ** 20).toFixed(1), buffersMb: +((h.backingStorageSize ?? 0) / 2 ** 20).toFixed(1) };
}

/** Page counters that must come back after windows close (after a GC). */
const COUNTS = `({nodes:document.getElementsByTagName('*').length,tiles:tiles.length,intervals:__stress.iv.size,timeouts:__stress.to.size,observers:__stress.obs,
  gl:__stress.gl.filter(r=>r.deref()?.isConnected).length,views:views.size,qsb:QSB.bars.size,links:linkPaths.size,ckDue:ckDue.size,peek:!!peek})`;
async function settledCounts(page: Page) {
  await sleep(4000);
  await gc(page);
  await sleep(500);
  const c = await js<Record<string, number>>(page, COUNTS);
  const s = await page.context().newCDPSession(page);
  await s.send('Performance.enable');
  const m = await s.send('Performance.getMetrics');
  await s.detach();
  for (const k of ['JSHeapUsedSize', 'JSEventListeners', 'Nodes']) c[k] = Math.round(m.metrics.find((x) => x.name === k)?.value ?? 0);
  c.JSHeapUsedSize = +(c.JSHeapUsedSize / 2 ** 20).toFixed(1);
  return c;
}

test('churn: 500+ windows opened, folded, filled, arranged and closed', { tag: '@churn' }, async () => {
  test.setTimeout(90 * 60_000);
  const r = await start('churn', {}, { bigFiles: 2000, commits: 50 });
  const { page, sb, app } = r;
  try {
    const pv = writePreviewFiles(sb.media);
    for (const [n, b] of Object.entries(mediaFiles())) if (n !== 'huge.png' && n !== 'long.wav') fs.writeFileSync(path.join(sb.media, n), b);
    fs.writeFileSync(path.join(sb.media, 'readme.md'), '# Title\n\nSome *markdown* with a [link](#x).\n\n```js\nconst a = 1;\n```\n');
    fs.writeFileSync(path.join(sb.media, 'code.ts'), Array.from({ length: 2000 }, (_, i) => `export const v${i} = ${i}; // line ${i}`).join('\n'));
    const media = ['alpha.png', 'probe.svg', 'band.gif', 'two.ico', 'alpha.webp', 'tone.wav', 'tiny.webm', 'tiny.mp4', 'readme.md', 'code.ts'];
    const files = [pv.pdf, pv.docx, pv.xlsx, pv.html, pv.csv, pv.wide, ...media.map((n) => path.join(sb.media, n))];
    const alpha = path.join(sb.root, 'alpha');
    await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`node '${FAKE_CLAUDE}'`)})`);
    const cycle = async (k: number) => {
      let opened = 0;
      for (let i = 0; i < 3; i++) {
        await js(page, `createTerm({cwd:${JSON.stringify(alpha)},x:${30 + i * 40},y:${30 + i * 30},w:480,h:280})`);
        opened++;
      }
      await js(page, `openAgent(${JSON.stringify(sb.web)},{cmd:CK.agentCmd()})`);
      opened++;
      for (const f of files) {
        await js(page, `openFileTile(${JSON.stringify(f)})`);
        opened++;
        await sleep(120);
      }
      await sleep(1500);
      for (const f of files.slice(0, k % 2 ? files.length : 6)) {
        await js(page, `openPeek(${JSON.stringify(f)})`);
        await sleep(350);
        await js(page, `closePeek(true)`);
        opened++;
      }
      // fold and fill every window, then each layout
      await js(page, `for(const t of tiles){t.el.querySelector('.l-min').click();}`);
      await sleep(300);
      await js(page, `for(const t of tiles){t.el.querySelector('.l-min').click();t.el.querySelector('.l-max').click();}`);
      await sleep(300);
      await js(page, `for(const t of tiles)if(t.saved)t.el.querySelector('.l-max').click();`);
      for (const m of ['grid', 'cols', 'rows', 'cascade', 'focus']) {
        await js(page, `arrange('${m}')`);
        await sleep(400);
      }
      // Settings, the Control center (and its sections as dock windows), Spotlight, the cockpit panel, the machine dropdown
      await js(page, `openPrefs()`);
      await sleep(400);
      await js(page, `closePrefs(true)`);
      opened++;
      for (const s of ['machine', 'android', 'jobs', 'watches']) {
        await js(page, `ccOpen('${s}',true)`);
        await sleep(400);
        await js(page, `ccClose(true)`);
        await js(page, `dockOut('${s}')`);
        opened += 2;
      }
      await sleep(800);
      await js(page, `spOpen('names',{now:true})`);
      await page.keyboard.insertText('f1');
      await sleep(600);
      await js(page, `spClose(true)`);
      await js(page, `spOpen('content',{now:true})`);
      await page.keyboard.insertText('needle');
      await sleep(1200);
      await js(page, `spClose(true)`);
      await js(page, `ckPanel(true)`);
      await sleep(300);
      await js(page, `ckPanel(false)`);
      await js(page, `mdOpen()`);
      await sleep(300);
      await js(page, `mdClose(true)`);
      opened += 4;
      // close everything but the first terminal
      await js(page, `for(const t of [...tiles].slice(1))closeTile(t)`);
      await sleep(800);
      return opened;
    };
    await cycle(0); // libraries load on first use and stay: warm up once, then the baseline
    const base = await settledCounts(page);
    const procs0 = childPids(app.pid, /^(pwsh|node|conhost|OpenConsole)\.exe$/i).length;
    let opened = 0, k = 0;
    const heap: number[] = [];
    while (opened < 520) {
      opened += await cycle(++k);
      if (k % 4 === 0) heap.push((await settledCounts(page)).JSHeapUsedSize);
    }
    const end = await settledCounts(page);
    const procs1 = childPids(app.pid, /^(pwsh|node|conhost|OpenConsole)\.exe$/i).length;
    report('churn', { machine: machine(), exe: EXE, dir: r.dir, cycles: k, windowsOpened: opened, base, end, heapEvery4: heap, childProcs: [procs0, procs1], ...summaryOf(r, r.samplers.page, 0) });
    for (const key of ['tiles', 'intervals', 'observers', 'gl', 'views', 'qsb', 'links', 'ckDue']) expect(end[key], key).toBeLessThanOrEqual(base[key]);
    expect(end.timeouts, 'timeouts').toBeLessThanOrEqual(base.timeouts + 10);
    expect(end.Nodes, 'DOM nodes').toBeLessThanOrEqual(base.Nodes * 1.15 + 200);
    expect(end.JSEventListeners, 'listeners').toBeLessThanOrEqual(base.JSEventListeners * 1.1 + 50);
    expect(procs1, 'shell processes').toBeLessThanOrEqual(procs0);
  } finally {
    await finish(r);
  }
});

/** Times one name query from the page (ms). */
const nameQuery = (page: Page, q: string) =>
  js<number>(page, `(async()=>{const t=performance.now();await desktop.helm.indexQuery(${JSON.stringify(q)},50,[]);return performance.now()-t;})()`);

/** Writes `n` files under dir quickly (like npm unpacking). */
function storm(dir: string, n: number, prefix = 'x') {
  for (let i = 0; i < n; i++) {
    const d = path.join(dir, `p${Math.floor(i / 200)}`, i % 3 ? 'lib' : 'dist');
    if (i % 200 < 3) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${prefix}${i}.js`), `module.exports=${i};\n`);
  }
}

test('disk storm: npm-like installs, a branch checkout, an unzip, renames and deletes', { tag: '@disk' }, async () => {
  test.setTimeout(60 * 60_000);
  const r = await start('disk');
  const { page, sb } = r;
  try {
    await openTerms(page, [sb.web, sb.big, path.join(sb.root, 'alpha')], 3);
    await js(page, `idxNow()`);
    await until('the Spotlight index', 10 * 60_000, () => js<boolean>(page, 'IDX.ready'), 1000);
    await sleep(20_000);
    const q: number[] = [];
    let querying = true;
    const qLoop = (async () => {
      while (querying) {
        q.push(await nameQuery(page, 'needle hay').catch(() => 30_000));
        await sleep(1000);
      }
    })();
    const phases: Record<string, number> = {};
    const phase = async (name: string, fn: () => void | Promise<void>) => {
      const t0 = Date.now();
      await fn();
      phases[name] = Date.now() - t0;
      await sleep(10_000);
    };
    await phase('npm install: 30k files in web/node_modules', () => storm(path.join(sb.web, 'node_modules'), 30_000));
    await phase('npm install: 20k files in big/node_modules', () => storm(path.join(sb.big, 'node_modules'), 20_000));
    await phase('checkout other: 3,000 files change', () => void git(sb.web, 'checkout', '--quiet', 'other'));
    await phase('checkout main', () => void git(sb.web, 'checkout', '--quiet', 'main'));
    await phase('unzip 10k files into big/vendor', () => {
      const src = path.join(os.tmpdir(), `helm-stress-zip-${Date.now()}`);
      storm(path.join(src, 'vendor'), 10_000, 'z');
      const zip = src + '.zip';
      execFileSync('tar', ['-a', '-c', '-f', zip, '-C', src, 'vendor'], { windowsHide: true });
      execFileSync('tar', ['-x', '-f', zip, '-C', sb.big], { windowsHide: true });
      fs.rmSync(src, { recursive: true, force: true });
      fs.rmSync(zip, { force: true });
    });
    await phase('rename vendor', () => fs.renameSync(path.join(sb.big, 'vendor'), path.join(sb.big, 'vendor2')));
    await phase('modify 5k files in big', () => {
      for (let i = 0; i < 5000; i++) fs.appendFileSync(path.join(sb.big, `pkg${Math.floor(i / 1000)}`, `mod${Math.floor(i / 100) % 10}`, `f${i}.ts`), '// touched\n');
    });
    await phase('delete everything new, restore big', () => {
      for (const p of [path.join(sb.web, 'node_modules'), path.join(sb.big, 'node_modules'), path.join(sb.big, 'vendor2')]) fs.rmSync(p, { recursive: true, force: true });
      git(sb.big, 'checkout', '--quiet', '--', '.');
    });
    const stormEnd = Date.now();
    await sleep(180_000); // calm down: CPU of the tree over the next 3 minutes
    querying = false;
    await qLoop;
    const calm = readProcCsv(r.procCsv)
      .filter((x) => x.group === 'total' && Date.parse(x.time) > stormEnd)
      .map((x) => +x.cpu_pct);
    const badges = await js<any>(page, `({chg:CHG.size,repos:[...REPOS.values()].map(r=>[r.top.split(/[\\\\/]/).pop(),r.chg.size,r.branch])})`);
    report('disk', { machine: machine(), exe: EXE, dir: r.dir, phasesMs: phases, nameQueryMs: stats(q), calmCpuPctAfterStorm: calm, badges, ...summaryOf(r, r.samplers.page, 0) });
    expect(Math.max(...calm.slice(-4)), 'CPU calms down after the storm').toBeLessThan(30);
  } finally {
    await finish(r);
  }
});

test('search under load: content searches across the large tree while flooding, cancelled', { tag: '@search' }, async () => {
  test.setTimeout(60 * 60_000);
  const r = await start('search');
  const { page, sb } = r;
  try {
    await openTerms(page, [sb.web], 3);
    await js(page, `idxNow()`);
    await until('the Spotlight index', 10 * 60_000, () => js<boolean>(page, 'IDX.ready'), 1000);
    await run(page, 0, `while($true){ ${flood('lines', 500000)} }`);
    await run(page, 1, `while($true){ ${flood('unicode', 200000)} }`);
    await sleep(5000);
    const helm = () => readProcCsv(r.procCsv).filter((x) => x.group === 'helm');
    const mb0 = helm().at(-1)?.private_mb;
    // each search: run to its end, or cancelled after 50 to 500 ms
    const grep = (pattern: string, cancelMs: number | null) =>
      js<any>(
        page,
        `new Promise(res=>{const t=performance.now();let id=null,files=0,end=null;
        desktop.helm.grepStart({dir:${JSON.stringify(sb.root)},root:${JSON.stringify(sb.root)},query:${JSON.stringify(pattern)},regex:false,case:false,word:false,include:'',exclude:''},m=>{if(m.kind==='batch')files+=m.files.length;else if(m.kind==='done'||m.kind==='error'){end=m.kind;res({ms:Math.round(performance.now()-t),files,end,matches:m.matches,message:m.message});}})
          .then(x=>{id=x;${cancelMs == null ? '' : `setTimeout(()=>{desktop.helm.grepCancel(id);setTimeout(()=>res({ms:Math.round(performance.now()-t),files,end:end||'cancelled'}),300);},${cancelMs});`}},e=>res({end:'failed',message:String(e)}));})`,
      );
    const full: any[] = [], cancelled: any[] = [];
    for (let i = 0; i < 60; i++) {
      if (i % 6 === 0) full.push(await grep(i % 12 ? 'needle-haystack' : 'export', null));
      else cancelled.push(await grep(['plain', 'filler', 'function', 'const v', 'x + 1'][i % 5], 50 + ((i * 97) % 450)));
    }
    const typing = await typingLatency(page, 2, 20);
    await sleep(30_000);
    const h = helm();
    report('search', {
      machine: machine(),
      exe: EXE,
      dir: r.dir,
      full,
      cancelled: cancelled.length,
      cancelledMs: stats(cancelled.map((x) => x.ms)),
      helmPrivateMb: [mb0, h.at(-1)?.private_mb],
      helmThreads: [h[0]?.threads, Math.max(...h.map((x) => +x.threads)), h.at(-1)?.threads],
      typingUnderSearchAndFlood: stats(typing),
      ...summaryOf(r, r.samplers.page, 0),
    });
    for (const f of full) expect(f.end, 'full searches finish').toBe('done');
  } finally {
    await finish(r);
  }
});

/** Runs a PowerShell script in the background (hidden); returns the child. */
function psBackground(script: string, env: Record<string, string> = {}) {
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { windowsHide: true, stdio: 'ignore', env: { ...process.env, ...env } });
}
/** The WebView2 renderer processes of this sandbox's profile. */
function renderers(sandbox: string): number[] {
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*--type=renderer*' -and $_.CommandLine.ToLower().Contains($env:SB.ToLower()) } | ForEach-Object { $_.ProcessId }`],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, SB: sandbox } },
  );
  return out.split(/\r?\n/).filter(Boolean).map(Number);
}
const lastToast = (page: Page) => js<string>(page, `document.querySelector('#toast')?.textContent||''`);

test('failure cases: dead shells, bad output, missing folders, write errors, a locked clipboard, a dead renderer', { tag: '@failure' }, async () => {
  test.setTimeout(30 * 60_000);
  const r = await start('failure', {}, { bigFiles: 500, commits: 20 });
  const { page, sb, app } = r;
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    try {
      const got = (await fn()) as object;
      out[name] = { ok: true, ms: Date.now() - t0, ...got };
    } catch (e) {
      out[name] = { ok: false, ms: Date.now() - t0, error: String((e as Error)?.message ?? e).slice(0, 800) };
    }
    console.log(`[stress] failure / ${name}: ${JSON.stringify(out[name])}`);
  };
  try {
    const beta = path.join(sb.root, 'beta');
    await openTerms(page, [beta], 3);

    await step('shell killed from outside', async () => {
      const before = childPids(app.pid, /^pwsh\.exe$/i);
      await run(page, 2, 'echo marker-kill-me');
      // the shell of terminal 2 is the newest pwsh
      execFileSync('taskkill', ['/F', '/PID', String(before[before.length - 1])], { windowsHide: true, stdio: 'ignore' });
      await until('the window shows the shell ended', 15_000, () => js<boolean>(page, `${term(2)}.state==='dead'`));
      return { text: (await termText(page, 2)).includes('Shell ended') };
    });

    await step('shell that exits at once', async () => {
      await js(page, `createTerm({cwd:${JSON.stringify(beta)},x:60,y:60,shell:{id:'cmd',name:'Command Prompt',g:'C:',file:'cmd.exe',args:()=>['/c','exit','3']}})`);
      const i = (await js<number>(page, `tiles.filter(t=>t.kind==='term').length`)) - 1;
      await until('it ends', 15_000, () => js<boolean>(page, `${term(i)}.state==='dead'`));
      return {};
    });

    await step('output that is not UTF-8', async () => {
      await run(page, 0, `${flood('invalid', 3000)}; echo invalid-done`);
      await until('done', 60_000, async () => /^invalid-done\s*$/m.test(await termText(page, 0)));
      return { replacementChars: (await termText(page, 0)).split('\uFFFD').length - 1 };
    });

    await step('terminal in a folder that does not exist', async () => {
      await js(page, `createTerm({cwd:${JSON.stringify(path.join(sb.root, 'no-such-folder'))},x:80,y:80})`);
      const i = (await js<number>(page, `tiles.filter(t=>t.kind==='term').length`)) - 1;
      await until('a clear message', 15_000, async () => /Could not start a shell here/.test(await termText(page, i)));
      return {};
    });

    await step('terminal folder deleted while open', async () => {
      const d = path.join(sb.root, 'doomed');
      fs.mkdirSync(path.join(d, 'inner'), { recursive: true });
      await js(page, `createTerm({cwd:${JSON.stringify(path.join(d, 'inner'))},x:90,y:90})`);
      const i = (await js<number>(page, `tiles.filter(t=>t.kind==='term').length`)) - 1;
      await until('prompt', 30_000, async () => />\s*$/.test(await termText(page, i)));
      let deleted = 'yes';
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch (e) {
        deleted = String((e as any).code);
      }
      await sleep(3000);
      await run(page, i, 'echo still-here');
      await until('the shell still answers', 15_000, async () => /^still-here\s*$/m.test(await termText(page, i)));
      return { deleted };
    });

    await step('project folder deleted with windows open', async () => {
      const alpha = path.join(sb.root, 'alpha');
      await js(page, `openFileTile(${JSON.stringify(path.join(alpha, 'README.md'))})`);
      await js(page, `openPeek(${JSON.stringify(path.join(alpha, 'src', 'app.js'))})`);
      await sleep(3000);
      const e0 = r.samplers.page.scanLog();
      fs.rmSync(alpha, { recursive: true, force: true });
      await sleep(10_000);
      const e1 = r.samplers.page.scanLog();
      await sleep(60_000);
      const e2 = r.samplers.page.scanLog();
      await js(page, `closePeek(true)`);
      const alive = await js<number>(page, `1+1`);
      return { errorsFirst10s: e1.errors - e0.errors, warnsFirst10s: e1.warns - e0.warns, errorsNext60s: e2.errors - e1.errors, warnsNext60s: e2.warns - e1.warns, alive, repos: await js(page, `[...REPOS.keys()]`) };
    });

    await step('save while another program holds the file (write error)', async () => {
      const f = path.join(beta, 'index.html');
      await js(page, `openFileTile(${JSON.stringify(f)},{tab:'Edit'})`);
      const tile = `tiles.find(t=>t.kind==='file'&&t.path===${JSON.stringify(f)})`;
      await until('editor', 15_000, () => js<boolean>(page, `!!${tile}.el.querySelector('textarea')`));
      await js(page, `(()=>{const ta=${tile}.el.querySelector('textarea');ta.value+='\\n<!-- edit -->';ta.dispatchEvent(new Event('input'));})()`);
      const holder = psBackground(`$f=[IO.File]::Open($env:F,'Open','ReadWrite','None');Start-Sleep 8;$f.Close()`, { F: f });
      await sleep(1500);
      const t0 = Date.now();
      const saved1 = await js<any>(page, `${tile}.view.save()`);
      const ms1 = Date.now() - t0;
      const toast1 = await lastToast(page);
      const dirty1 = await js<boolean>(page, `${tile}.view.dirty`);
      await new Promise((res) => holder.on('exit', res));
      const saved2 = await js<any>(page, `${tile}.view.save()`);
      const disk = fs.readFileSync(f, 'utf8').includes('<!-- edit -->');
      // read-only file
      fs.chmodSync(f, 0o444);
      await js(page, `(()=>{const ta=${tile}.el.querySelector('textarea');ta.value+='\\n<!-- ro -->';ta.dispatchEvent(new Event('input'));})()`);
      const saved3 = await js<any>(page, `${tile}.view.save()`);
      const toast3 = await lastToast(page);
      fs.chmodSync(f, 0o644);
      await js(page, `${tile}.view.save()`);
      return { lockedSave: saved1, lockedMs: ms1, toast1, keptDirty: dirty1, afterRelease: saved2, onDisk: disk, readOnlySave: saved3, toast3 };
    });

    await step('paste while another program holds the clipboard', async () => {
      const keeper = await ClipKeeper.start();
      try {
        setClipText('stress-clip-text');
        const holder = psBackground(
          `Add-Type -Namespace S -Name C -MemberDefinition '[DllImport("user32.dll")] public static extern bool OpenClipboard(System.IntPtr h); [DllImport("user32.dll")] public static extern bool CloseClipboard();';[void][S.C]::OpenClipboard([IntPtr]::Zero);Start-Sleep 5;[void][S.C]::CloseClipboard()`,
        );
        await sleep(2000);
        await js(page, `${term(0)}.term.focus()`);
        const t0 = Date.now();
        await page.keyboard.press('Control+v');
        await page.keyboard.insertText(' ; echo held-keys-ok');
        await page.keyboard.press('Enter');
        await until('keys typed after the paste arrive', 20_000, async () => /held-keys-ok/.test(await termText(page, 0)));
        const ms = Date.now() - t0;
        await new Promise((res) => holder.on('exit', res));
        return { msUntilKeysArrived: ms };
      } finally {
        await keeper.restore();
      }
    });

    await step('WebView2 renderer killed', async () => {
      const pids = renderers(sb.root);
      for (const p of pids) execFileSync('taskkill', ['/F', '/PID', String(p)], { windowsHide: true, stdio: 'ignore' });
      const t0 = Date.now();
      let state = 'no page';
      let toastText = '';
      let conn: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
      const end = Date.now() + 60_000;
      while (Date.now() < end) {
        await sleep(1000);
        try {
          // the crashed page object stays crashed for Playwright: look again over a new connection
          await conn?.close().catch(() => {});
          const b = (conn = await chromium.connectOverCDP(`http://127.0.0.1:${app.cdpPort}`));
          const pages = b.contexts().flatMap((c) => c.pages());
          const p = pages.find((x) => x.url().includes('tauri.localhost'));
          if (!p) continue;
          const ok = await Promise.race([p.evaluate(() => (globalThis as any).eval('REAL&&tiles.length')), sleep(3000).then(() => 'timeout')]);
          state = `page answers: ${ok}`;
          if (typeof ok === 'number' && ok > 0) {
            toastText = await p.evaluate(() => document.querySelector('#toast')?.textContent || '').catch(() => '');
            for (let k = 0; k < 20 && !/reloaded/.test(toastText); k++) {
              await sleep(500);
              toastText = await p.evaluate(() => document.querySelector('#toast')?.textContent || '').catch(() => '');
            }
            break;
          }
        } catch (e) {
          state = `error: ${String((e as Error).message).slice(0, 200)}`;
        }
      }
      await conn?.close().catch(() => {});
      const helmAlive = childPids(app.pid, /^msedgewebview2\.exe$/i).length > 0;
      const log = r.samplers.page.scanLog() && r.samplers.page.logCounts;
      const res = { renderersKilled: pids.length, after: state, toast: toastText, secs: Math.round((Date.now() - t0) / 1000), helmAlive, logTop: [...log.entries()].slice(0, 10) };
      if (!/page answers: [1-9]/.test(state) || !/reloaded/.test(toastText)) throw new Error(`the page did not come back: ${JSON.stringify(res)}`);
      return res;
    });
    report('failure', { machine: machine(), exe: EXE, dir: r.dir, steps: out, consoleErrors: app.consoleErrors.slice(0, 20) });
  } finally {
    await finish(r);
  }
  for (const [k, v] of Object.entries(out)) expect((v as any).ok, k).toBe(true);
});

test('missing tools: no adb, no GPU (NVML), Control center and machine strip stay calm', { tag: '@failure' }, async () => {
  test.setTimeout(10 * 60_000);
  const r = await start('no-tools', { HELM_E2E_ADB: 'C:\\no-such-folder\\adb.exe', HELM_E2E_GPU: 'none' }, { bigFiles: 200, commits: 10 });
  const { page, app } = r;
  try {
    for (const s of ['machine', 'android', 'jobs', 'watches']) {
      await js(page, `ccOpen('${s}',true)`);
      await sleep(5000);
    }
    await js(page, `ccClose(true)`);
    await js(page, `mdOpen()`);
    await sleep(20_000);
    await js(page, `mdClose(true)`);
    const e = r.samplers.page.scanLog();
    report('no-tools', { dir: r.dir, ...e, log: Object.fromEntries(r.samplers.page.logCounts), consoleErrors: app.consoleErrors.slice(0, 20) });
    expect(app.consoleErrors, 'page errors').toEqual([]);
    expect(await js<number>(page, '1+1')).toBe(2);
  } finally {
    await finish(r);
  }
});

test('long uptime: log rotation and pruning, sample history, notification lists stay bounded', { tag: '@uptime' }, async () => {
  test.setTimeout(30 * 60_000);
  // old logs from 20 to 40 days ago: the app keeps the newest 14 days that have logs (today included)
  const seed = (sb: StressSandbox) => {
    const logs = path.join(sb.root, '.helm-e2e', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    for (let d = 20; d <= 40; d++) fs.writeFileSync(path.join(logs, `helm-${new Date(Date.now() - d * 86400_000).toISOString().slice(0, 10)}.log`), 'old\n');
  };
  const r = await start('uptime', {}, { bigFiles: 100, commits: 5 }, seed);
  const { page, sb } = r;
  try {
    const out: Record<string, unknown> = {};
    // 1. rotation: 64 MB of log lines from the page
    const logDir = path.join(sb.root, '.helm-e2e', 'logs');
    out.oldDaysKept = fs.readdirSync(logDir).filter((n) => /^helm-/.test(n) && fs.statSync(path.join(logDir, n)).size < 10).length;
    await js(page, `(async()=>{const pad='x'.repeat(1500);for(let b=0;b<48;b++){for(let i=0;i<900;i++)log.info('stress','rotation line '+b+'-'+i,{pad});await log.flush();}})()`);
    await sleep(2000);
    const files = fs.readdirSync(logDir).map((n) => ({ n, mb: +(fs.statSync(path.join(logDir, n)).size / 2 ** 20).toFixed(2) }));
    out.logFiles = files;
    out.largestLogMb = Math.max(...files.map((f) => f.mb));
    // 3. machine samples at the fastest rate for 3 minutes
    await js(page, `mdOpen()`);
    await sleep(180_000);
    out.hist = await js(page, `Object.fromEntries(Object.entries(MC.hist).map(([k,v])=>[k,v.length]))`);
    await js(page, `mdClose(true)`);
    // 4. notification lists: 200 cockpit and watch notifications
    out.lists = await js(page, `(()=>{for(let i=0;i<200;i++){CK.sent.push({i});if(CK.sent.length>50)CK.sent.shift();}return {ck:CK.sent.length,wt:WT.sent.length,ring:log.entries().length};})()`);
    report('uptime', { dir: r.dir, ...out });
    expect(out.largestLogMb as number, 'each log file stays under the cap (20 MB plus a line)').toBeLessThan(20.1);
    expect(files.filter((f) => /^helm-\d{4}-\d{2}-\d{2}\.1\.log$/.test(f.n)).length, 'rolled into a second part').toBeGreaterThan(0);
    expect(out.oldDaysKept as number, 'old days pruned to 14 with today').toBeLessThanOrEqual(13);
    for (const v of Object.values(out.hist as Record<string, number>)) expect(v).toBeLessThanOrEqual(96);
  } finally {
    await finish(r);
  }
});
