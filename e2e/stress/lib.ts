import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CDPSession, Page } from '@playwright/test';
import { logFiles, REPO, sandboxLogs } from '../fixtures/paths';
import { makeSandbox } from '../fixtures/sandbox';

/** Helpers for the stress and soak runs: sandbox, samplers, latency probes, numbers. */

export const STRESS_DIR = path.join(REPO, 'e2e', 'stress');
export const FLOOD = path.join(STRESS_DIR, 'flood.mjs');
export const FAKE_CLAUDE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');
/** Where the CSVs and the summary of each run go (git-ignored). */
export const OUT_DIR = path.join(REPO, 'e2e', 'test-results', 'stress');

export const js = <T = unknown>(page: Page, expr: string) =>
  page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' };
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: GIT_ENV, stdio: 'pipe', maxBuffer: 256 * 2 ** 20 });
const gitId = ['-c', 'user.name=Helm Stress', '-c', 'user.email=stress@helm.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];

/** Writes `n` files under `dir` in folders of 100 (and 10 per level), with searchable lines. */
export function writeTree(dir: string, n: number, prefix = 'f') {
  for (let i = 0; i < n; i++) {
    const sub = path.join(dir, `pkg${Math.floor(i / 1000)}`, `mod${Math.floor(i / 100) % 10}`);
    if (i % 100 === 0) fs.mkdirSync(sub, { recursive: true });
    const words = i % 97 === 0 ? 'needle-haystack TODO stress marker' : 'plain filler text';
    fs.writeFileSync(path.join(sub, `${prefix}${i}.ts`), `// ${words} ${i}\nexport const v${i} = ${i};\nexport function f${i}(x: number) { return x + ${i}; }\n`);
  }
}

/** git init + one commit of everything (fast: one add). */
export function commitAll(dir: string, msg = 'first') {
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, ...gitId, 'add', '-A');
  git(dir, ...gitId, 'commit', '--quiet', '--no-verify', '-m', msg);
}

/** A repo with `n` commits, made with git fast-import (seconds for thousands). */
export function manyCommits(dir: string, n: number) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '--quiet', '--initial-branch=main');
  let s = '';
  const t = 1_700_000_000;
  for (let i = 1; i <= n; i++) {
    const body = `line ${i}\n`;
    const msg = `commit ${i}: change file ${i % 50}`;
    s += `commit refs/heads/main\nmark :${i}\ncommitter Helm Stress <stress@helm.invalid> ${t + i * 60} +0000\ndata ${Buffer.byteLength(msg)}\n${msg}\n`;
    if (i > 1) s += `from :${i - 1}\n`;
    s += `M 644 inline src/file${i % 50}.txt\ndata ${Buffer.byteLength(body)}\n${body}\n`;
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, input: s, env: GIT_ENV, windowsHide: true, maxBuffer: 64 * 2 ** 20 });
  git(dir, 'checkout', '--quiet', '-f', 'main');
}

export type StressSandbox = { root: string; big: string; history: string; web: string; media: string };

/**
 * The stress sandbox: the e2e sandbox (alpha, beta, notes) plus
 * - `big`: `bigFiles` files in a git project (the large tree),
 * - `history`: a git project with `commits` commits,
 * - `web`: a git project for disk storms (with a second branch that changes 3,000 files),
 * - `media`: preview files of every kind.
 */
export function makeStressSandbox({ bigFiles = 100_000, commits = 5000 } = {}): StressSandbox {
  const root = makeSandbox();
  const big = path.join(root, 'big');
  writeTree(big, bigFiles);
  fs.writeFileSync(path.join(big, '.gitignore'), 'node_modules/\ndist/\n');
  commitAll(big);
  const history = path.join(root, 'history');
  manyCommits(history, commits);
  const web = path.join(root, 'web');
  writeTree(path.join(web, 'src'), 3000, 'w');
  fs.writeFileSync(path.join(web, '.gitignore'), 'node_modules/\n');
  commitAll(web);
  git(web, 'checkout', '--quiet', '-b', 'other');
  for (let i = 0; i < 3000; i++) {
    const p = path.join(web, 'src', `pkg${Math.floor(i / 1000)}`, `mod${Math.floor(i / 100) % 10}`, `w${i}.ts`);
    fs.writeFileSync(p, `// other branch ${i}\nexport const v${i} = ${-i};\n`);
  }
  git(web, ...gitId, 'commit', '--quiet', '--no-verify', '-am', 'other branch');
  git(web, 'checkout', '--quiet', 'main');
  const media = path.join(root, 'media');
  fs.mkdirSync(media, { recursive: true });
  return { root, big, history, web, media };
}

/** The process sampler (sampler.ps1) on the app's tree; `stop()` ends it. */
export function startProcSampler(pid: number, csv: string, seconds = 15) {
  fs.mkdirSync(path.dirname(csv), { recursive: true });
  const stopFile = csv + '.stop';
  fs.rmSync(stopFile, { force: true });
  const child: ChildProcess = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(STRESS_DIR, 'sampler.ps1'), '-RootPid', String(pid), '-Out', csv, '-Seconds', String(seconds), '-Stop', stopFile],
    { windowsHide: true, stdio: 'ignore' },
  );
  return {
    stop: async () => {
      fs.writeFileSync(stopFile, '');
      const end = Date.now() + 30_000;
      while (child.exitCode === null && Date.now() < end) await sleep(200);
      if (child.exitCode === null) child.kill();
      fs.rmSync(stopFile, { force: true });
    },
  };
}

/**
 * Counters the page cannot give through CDP: live intervals, pending timeouts, observers
 * observing, WebGL contexts in the document, and long tasks. Added before the page loads
 * (call before the reload). Cheap: a Set per kind.
 */
export const PROBE = `(() => {
  if (window.__stress) return;
  const S = window.__stress = { iv: new Set(), to: new Set(), obs: 0, gl: [], long: [], lostGl: 0 };
  const si = window.setInterval, ci = window.clearInterval, st = window.setTimeout, ct = window.clearTimeout;
  window.setInterval = function (...a) { const id = si.apply(this, a); S.iv.add(id); return id; };
  window.clearInterval = function (id) { S.iv.delete(id); return ci.call(this, id); };
  window.setTimeout = function (f, ...a) { let id; const g = typeof f === 'function' ? function (...x) { S.to.delete(id); return f.apply(this, x); } : f; id = st.call(this, g, ...a); S.to.add(id); return id; };
  window.clearTimeout = function (id) { S.to.delete(id); return ct.call(this, id); };
  const fin = new FinalizationRegistry((o) => { if (o.on) S.obs--; });
  for (const name of ['ResizeObserver', 'MutationObserver', 'IntersectionObserver', 'PerformanceObserver']) {
    const Orig = window[name]; if (!Orig) continue;
    const W = class extends Orig {
      constructor(...a) { super(...a); const o = { on: false }; this.__o = o; fin.register(this, o); }
      observe(...a) { if (!this.__o.on) { this.__o.on = true; S.obs++; } return super.observe(...a); }
      disconnect() { if (this.__o.on) { this.__o.on = false; S.obs--; } return super.disconnect(); }
    };
    Object.defineProperty(window, name, { value: W, configurable: true, writable: true });
  }
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
    const c = gc.call(this, kind, ...a);
    if (c && /webgl/.test(kind) && !this.__gl) { this.__gl = true; S.gl.push(new WeakRef(this)); this.addEventListener('webglcontextlost', () => S.lostGl++); }
    return c;
  };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); } catch {}
})();`;

/** One row of page numbers. Long tasks are the ones since the last call. */
export const PAGE_SAMPLE = `(() => {
  const S = window.__stress || { iv: new Set(), to: new Set(), obs: 0, gl: [], long: [], lostGl: 0 };
  S.gl = S.gl.filter((r) => r.deref());
  const terms = tiles.filter((t) => t.term);
  let maxBuf = 0, maxAllowed = 0;
  for (const t of terms) { const b = t.term.buffer.active; maxBuf = Math.max(maxBuf, b.length); maxAllowed = Math.max(maxAllowed, t.term.rows + t.term.options.scrollback); }
  const long = S.long.splice(0);
  return {
    tiles: tiles.length, terms: terms.filter((t) => t.kind === 'term').length, agents: terms.filter((t) => t.kind === 'agent').length,
    gpu: tiles.filter((t) => t.gpu).length, glLive: S.gl.filter((r) => r.deref()?.isConnected).length, glLost: S.lostGl,
    intervals: S.iv.size, timeouts: S.to.size, observers: S.obs,
    longTasks: long.length, longest: long.length ? Math.max(...long) : 0, over200: long.filter((x) => x > 200).length,
    maxBuf, maxAllowed, dead: terms.filter((t) => t.state === 'dead').length,
  };
})()`;

export type PageRow = Record<string, number | string>;

/** Samples the page every `seconds` into a CSV: CDP metrics, the probe's counters, Helm's log. */
export class PageSampler {
  rows: PageRow[] = [];
  private timer?: NodeJS.Timeout;
  private cdp?: CDPSession;
  private t0 = Date.now();
  private logSeen = { errors: 0, warns: 0 };
  logCounts = new Map<string, number>();
  private busy = false;
  constructor(
    private page: Page,
    private csv: string,
    private sandbox: string,
  ) {}

  async start(seconds = 15) {
    this.cdp = await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Performance.enable');
    await this.sample();
    this.timer = setInterval(() => void this.sample(), seconds * 1000);
  }

  /** Errors and warnings in Helm's log so far, by area and message. */
  scanLog() {
    let errors = 0, warns = 0;
    const counts = new Map<string, number>();
    for (const f of logFiles(sandboxLogs(this.sandbox))) {
      for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
        const m = /^\S+ (ERROR|WARN)\s+(\S+)\s+(.*?)(?:  |$)/.exec(line);
        if (!m) continue;
        if (m[1] === 'ERROR') errors++;
        else warns++;
        const k = `${m[1]} ${m[2]} ${m[3]}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    this.logCounts = counts;
    return { errors, warns };
  }

  /** One row; a page that does not answer within 20 s (hung, or its process gone) gives none. */
  async sample(): Promise<PageRow | undefined> {
    if (this.busy || !this.cdp) return;
    this.busy = true;
    try {
      return await Promise.race([this.sampleNow(), sleep(20_000).then(() => undefined)]);
    } catch {
      return undefined;
    } finally {
      this.busy = false;
    }
  }

  private async sampleNow(): Promise<PageRow | undefined> {
    {
      const e0 = Date.now();
      const m = await this.cdp!.send('Performance.getMetrics');
      const metric = (n: string) => m.metrics.find((x) => x.name === n)?.value ?? 0;
      // ArrayBuffers (xterm's buffers, file bytes) live outside the JS heap numbers above
      const hu = (await this.cdp!.send('Runtime.getHeapUsage' as any).catch(() => ({}))) as { backingStorageSize?: number; embedderHeapUsedSize?: number };
      const p = await js<Record<string, number>>(this.page, PAGE_SAMPLE).catch(() => ({}) as Record<string, number>);
      const evalMs = Date.now() - e0;
      this.logSeen = this.scanLog();
      const row: PageRow = {
        time: new Date().toISOString(),
        elapsed_s: Math.round((Date.now() - this.t0) / 1000),
        heap_mb: +(metric('JSHeapUsedSize') / 2 ** 20).toFixed(1),
        heap_total_mb: +(metric('JSHeapTotalSize') / 2 ** 20).toFixed(1),
        buffers_mb: +((hu.backingStorageSize ?? 0) / 2 ** 20).toFixed(1),
        embedder_mb: +((hu.embedderHeapUsedSize ?? 0) / 2 ** 20).toFixed(1),
        nodes: metric('Nodes'),
        listeners: metric('JSEventListeners'),
        documents: metric('Documents'),
        frames: metric('Frames'),
        ...p,
        sample_ms: evalMs,
        log_errors: this.logSeen.errors,
        log_warns: this.logSeen.warns,
      };
      if (!this.rows.length) fs.writeFileSync(this.csv, Object.keys(row).join(',') + '\n');
      fs.appendFileSync(this.csv, Object.values(row).join(',') + '\n');
      this.rows.push(row);
      return row;
    }
  }

  async stop() {
    clearInterval(this.timer);
    while (this.busy) await sleep(50);
    await this.cdp?.detach().catch(() => {});
  }
}

/** Forces a full garbage collection in the page (for baselines that compare like with like). */
export async function gc(page: Page) {
  const s = await page.context().newCDPSession(page);
  await s.send('HeapProfiler.collectGarbage').catch(() => {});
  await s.detach().catch(() => {});
}

/** Rows of the process CSV, as objects. */
export function readProcCsv(csv: string) {
  if (!fs.existsSync(csv)) return [];
  const [head, ...lines] = fs.readFileSync(csv, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const keys = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [keys[i], i < 1 || i === 2 ? v : +v]))) as Record<string, any>[];
}

/** Least-squares slope of y over x (per unit of x). */
export function slope(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? num / den : 0;
}

export const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

/** Summary numbers of one column after `warmS` seconds: first, last, min, max, slope per hour. */
export function trend(rows: Record<string, any>[], col: string, warmS: number) {
  const r = rows.filter((x) => x.elapsed_s >= warmS && Number.isFinite(+x[col]));
  if (!r.length) return null;
  const v = r.map((x) => +x[col]);
  return {
    first: v[0],
    last: v[v.length - 1],
    min: Math.min(...v),
    max: Math.max(...v),
    perHour: +(slope(r.map((x) => x.elapsed_s / 3600), v)).toFixed(2),
  };
}

/** Process numbers per group (helm, renderer, webview2, shells, total), trends after warm-up. */
export function procSummary(csv: string, warmS: number) {
  const rows = readProcCsv(csv);
  const out: Record<string, any> = {};
  for (const g of ['helm', 'renderer', 'webview2', 'shells', 'total']) {
    const r = rows.filter((x) => x.group === g);
    const cpu = r.map((x) => +x.cpu_pct).filter(Number.isFinite);
    out[g] = {
      private_mb: trend(r, 'private_mb', warmS),
      ws_mb: trend(r, 'ws_mb', warmS),
      handles: trend(r, 'handles', warmS),
      threads: trend(r, 'threads', warmS),
      gdi: trend(r, 'gdi', warmS),
      user: trend(r, 'user', warmS),
      count: trend(r, 'count', warmS),
      cpu_pct_avg: cpu.length ? +(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(1) : 0,
      cpu_pct_max: cpu.length ? Math.max(...cpu) : 0,
    };
  }
  return out;
}

/** Terminals by kind, as an expression. */
export const term = (i: number, kind = 'term') => `tiles.filter(t=>t.kind==='${kind}')[${i}]`;
/** Runs a command line in terminal `i` (pwsh). */
export const run = (page: Page, i: number, cmd: string, kind = 'term') =>
  js(page, `${term(i, kind)}.sess.write(${JSON.stringify(cmd + '\r')})`);
/** The terminal's whole buffer as text. */
export const termText = (page: Page, i: number, kind = 'term') =>
  js<string>(page, `(()=>{const t=${term(i, kind)};if(!t)return '';const b=t.term.buffer.active,o=[];for(let y=0;y<b.length;y++)o.push(b.getLine(y)?.translateToString(true)??'');return o.join('\\n');})()`);

/** Waits until `fn` is truthy (polling), or throws after `ms`. */
export async function until<T>(what: string, ms: number, fn: () => Promise<T>, every = 250): Promise<T> {
  const end = Date.now() + ms;
  let last: unknown;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Error(`Timed out after ${ms} ms: ${what}${last ? ` (${last})` : ''}`);
    await sleep(every);
  }
}

/**
 * Typing latency into terminal `i` (an idle pwsh prompt): each letter goes in as text input
 * (the way a key's character reaches xterm), and the time runs from just before the input
 * until the page has parsed the echo (the letter shows on the cursor line). Returns ms per key.
 */
export async function typingLatency(page: Page, i: number, keys = 40, timeoutMs = 15_000): Promise<number[]> {
  await js(page, `(()=>{const t=${term(i)};t.term.focus();
    window.__lat={want:null,at:0,t:t};
    if(!t.__latHook)t.__latHook=t.term.onWriteParsed(()=>{const L=window.__lat;if(!L||!L.want)return;const b=t.term.buffer.active;
      const line=b.getLine(b.baseY+b.cursorY)?.translateToString(true)??'';if(line.includes(L.want)){L.at=performance.timeOrigin+performance.now();L.want=null;}});})()`);
  const out: number[] = [];
  let typed = '';
  for (let k = 0; k < keys; k++) {
    const ch = String.fromCharCode(97 + (k % 26));
    typed += ch;
    if (typed.length > 30) {
      await page.keyboard.press('Escape'); // PSReadLine: clear the line
      await sleep(150);
      typed = ch;
    }
    await js(page, `window.__lat.want=${JSON.stringify(typed)};window.__lat.at=0;`);
    const t0 = Date.now();
    await page.keyboard.insertText(ch);
    const end = t0 + timeoutMs;
    let at = 0;
    while (Date.now() < end) {
      at = await js<number>(page, 'window.__lat.at');
      if (at) break;
      await sleep(2);
    }
    out.push(at ? at - t0 : timeoutMs);
    await sleep(30);
  }
  await page.keyboard.press('Escape');
  return out;
}

export function stats(xs: number[]) {
  return { n: xs.length, p50: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(0, ...xs).toFixed(1) };
}

/** Writes a JSON summary next to the CSVs and prints it. */
export function report(name: string, data: unknown) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const f = path.join(OUT_DIR, `${name}.json`);
  fs.writeFileSync(f, JSON.stringify(data, null, 2));
  console.log(`[stress] ${name}: ${f}\n${JSON.stringify(data, null, 2)}`);
}

export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
export const machine = () => ({ cpu: os.cpus()[0]?.model, cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}` });

/** Process ids of the shells (pwsh) under the app, by parent walk. */
export function childPids(rootPid: number, name: RegExp): number[] {
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)" }'],
    { encoding: 'utf8', windowsHide: true },
  );
  const all = out.split(/\r?\n/).filter(Boolean).map((l) => { const [p, pp, n] = l.split('|'); return { pid: +p, ppid: +pp, name: n }; });
  const tree = new Set([rootPid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of all) if (!tree.has(p.pid) && tree.has(p.ppid)) { tree.add(p.pid); grew = true; }
  }
  return all.filter((p) => tree.has(p.pid) && p.pid !== rootPid && name.test(p.name)).map((p) => p.pid);
}

/**
 * One Chromium memory-infra dump of every WebView2 process: the size per top-level
 * allocator (partition_alloc, v8, blink_gc, malloc, cc, gpu, skia, canvas...), per process
 * type. Tells where a renderer's private bytes go when the JS heap does not.
 */
export async function memoryDump(browser: import('@playwright/test').Browser): Promise<Record<string, Record<string, number>>> {
  const s = await browser.newBrowserCDPSession();
  const chunks: string[] = [];
  const done = new Promise<void>((res) => s.on('Tracing.tracingComplete' as any, () => res()));
  s.on('Tracing.dataCollected' as any, (e: any) => chunks.push(...e.value.map((v: any) => JSON.stringify(v))));
  await s.send('Tracing.start' as any, {
    traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } },
    transferMode: 'ReportEvents',
  });
  await s.send('Tracing.requestMemoryDump' as any, { deterministic: true, levelOfDetail: 'detailed' }).catch(() => {});
  await s.send('Tracing.end' as any);
  await Promise.race([done, sleep(30_000)]);
  await s.detach().catch(() => {});
  const names: Record<number, string> = {};
  const out: Record<string, Record<string, number>> = {};
  const events = chunks.map((c) => JSON.parse(c));
  for (const e of events) if (e.ph === 'M' && e.name === 'process_labels') names[e.pid] = e.args?.labels;
  for (const e of events) if (e.ph === 'M' && e.name === 'process_name') names[e.pid] = `${e.args?.name}${names[e.pid] ? ' ' + names[e.pid] : ''}`;
  for (const e of events) {
    if (e.ph !== 'v' || !e.args?.dumps?.allocators) continue;
    const key = `${names[e.pid] ?? 'process'} ${e.pid}`;
    const row: Record<string, number> = {};
    for (const [name, a] of Object.entries<any>(e.args.dumps.allocators)) {
      if (name.includes('/')) continue; // top-level allocators only
      const size = a?.attrs?.effective_size?.value ?? a?.attrs?.size?.value;
      if (size) row[name] = +(parseInt(size, 16) / 2 ** 20).toFixed(1);
    }
    const pmd = e.args.dumps.process_totals;
    if (pmd?.private_footprint_bytes) row._private_footprint = +(parseInt(pmd.private_footprint_bytes, 16) / 2 ** 20).toFixed(1);
    out[key] = row;
  }
  return out;
}
