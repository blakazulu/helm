import { test as base, chromium, type Browser, type Page, type TestInfo } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_EXE, logFiles, sandboxLogs } from './paths';
import { makeSandbox, removeSandbox } from './sandbox';

/** The running app, connected over the Chrome DevTools Protocol. */
export type NovaApp = {
  /** The Nova page inside the app's WebView2. */
  page: Page;
  browser: Browser;
  pid: number;
  /** The sandbox folder the app uses as its root (NOVA_E2E_ROOT). */
  sandbox: string;
  /** Console errors and uncaught page errors since the page (re)loaded under test. */
  consoleErrors: string[];
  /** The WebView2 DevTools port (a test that loses its page can connect again). */
  cdpPort: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits until `fn` returns something truthy, or throws `what` after `ms`.
 * `abort` is checked before every try: when it returns a reason, the wait ends
 * at once with that reason (the app exiting during startup, for example)
 * instead of running out the clock.
 */
async function until<T>(
  what: string,
  ms: number,
  fn: () => Promise<T | undefined | null | false>,
  abort?: () => string | undefined,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const why = abort?.();
    if (why) throw new Error(`${why} (while waiting for ${what})`);
    const v = await fn().catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out after ${ms} ms: ${what}`);
    await sleep(200);
  }
}

/**
 * Ends the app and every process that used its sandbox, and waits until they
 * have exited, so the sandbox can be deleted right after:
 *
 * - the app's process tree (WebView2's browser process, shells and what they
 *   run), walked from `pid` only while that pid is still this build of the app;
 * - every process whose command line names a path in the sandbox: WebView2's renderer,
 *   GPU and utility processes carry its profile folder (`--user-data-dir`), and
 *   once the app has closed itself (a test pressed its close button) they are
 *   nobody's children any more, so a tree walk misses them.
 *
 * Nothing else is touched: never a process of the user's (their own Nova
 * included). Values go in through environment variables. Returns what was still
 * running when `waitMs` ran out (empty when all exited).
 */
function endSandboxProcesses(sandbox: string, pid: number | undefined, exe: string, waitMs = 20_000): string[] {
  const script = [
    "$ErrorActionPreference='Stop'",
    '$root=$env:NOVA_SANDBOX.ToLower().TrimEnd([char]92)+[char]92;$pid0=[int]$env:NOVA_PID;$exe=$env:NOVA_EXE.ToLower()',
    '$all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate,ExecutablePath)',
    '$mine=@{}',
    // the tree, only from a live app of this build, and only processes started after it (no reused ids)
    '$top=$all|Where-Object{$_.ProcessId -eq $pid0 -and $_.ExecutablePath -and $_.ExecutablePath.ToLower() -eq $exe}|Select-Object -First 1',
    'if($top){$mine[[int]$top.ProcessId]=$top;do{$grew=$false;foreach($p in $all){$id=[int]$p.ProcessId;' +
      'if(-not $mine.ContainsKey($id) -and $mine.ContainsKey([int]$p.ParentProcessId) -and $p.CreationDate -ge $top.CreationDate){$mine[$id]=$p;$grew=$true}}}while($grew)}',
    'foreach($p in $all){if($p.CommandLine -and $p.CommandLine.ToLower().Contains($root)){$mine[[int]$p.ProcessId]=$p}}',
    // the app first: its kill-on-close job then ends the shells
    'if($top){Stop-Process -Id $top.ProcessId -Force -ErrorAction SilentlyContinue};foreach($p in @($mine.Values)){Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue}',
    // exited means: no process with that id and that start time
    '$end=(Get-Date).AddMilliseconds([int]$env:NOVA_WAIT);do{$left=@($mine.Values|Where-Object{$q=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;$q -and [math]::Abs(($q.StartTime-$_.CreationDate).TotalSeconds) -lt 1});' +
      'if(-not $left.Count){break};Start-Sleep -Milliseconds 100}while((Get-Date) -lt $end)',
    "@($left|ForEach-Object{\"$($_.Name) $($_.ProcessId)\"})-join\"`n\"",
  ].join(';');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NOVA_SANDBOX: sandbox, NOVA_PID: String(pid ?? 0), NOVA_EXE: exe, NOVA_WAIT: String(waitMs) },
  });
  return out.split(/\r?\n/).filter(Boolean);
}

/**
 * Starts the debug build in sandbox mode on `sandbox` and connects to its WebView2.
 * `extraEnv` adds variables for one launch (test switches such as NOVA_E2E_ADMIN_DECLINED),
 * `args` command-line arguments (such as Nova's own `--deelevate-failed`), `exe` another build
 * of the app (only the performance run uses one).
 * The page is reloaded once with listeners attached, so console errors from
 * startup are caught too. `reload` false skips that reload and returns as soon as the
 * page is found (only the startup measurement uses it: it times the first load).
 */
export async function launchApp(
  sandbox: string,
  extraEnv: Record<string, string> = {},
  args: string[] = [],
  exe: string = APP_EXE,
  reload = true,
): Promise<{ app: NovaApp; stop: () => Promise<void> }> {
  if (!fs.existsSync(exe)) throw new Error(`No app build at ${exe}. The build-app setup project makes it.`);
  fs.rmSync(path.join(sandbox, '.nova-e2e', 'webview', 'EBWebView', 'DevToolsActivePort'), { force: true });
  const child = spawn(exe, args, {
    env: {
      ...process.env,
      NOVA_E2E: '1',
      NOVA_E2E_ROOT: sandbox,
      ...extraEnv,
    },
    stdio: 'ignore',
  });
  let exited = false;
  child.on('exit', () => (exited = true));
  const gone = () => (exited || child.exitCode !== null ? `the app exited during startup (code ${child.exitCode})` : undefined);

  // The DevTools port and the keep-drawing-while-covered switches come from the e2e window's
  // `additionalBrowserArgs` (e2e/tauri.e2e.json): WebView2 158 ignores WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS.
  // Port 0 means "any free port"; Chromium writes the one it got to DevToolsActivePort in the profile folder.
  const portFile = path.join(sandbox, '.nova-e2e', 'webview', 'EBWebView', 'DevToolsActivePort');
  let port = 0;
  let browser: Browser | undefined;
  /** Ends the app and everything that used the sandbox, and waits until they are gone. */
  const stop = async () => {
    await browser?.close().catch(() => {});
    const left = endSandboxProcesses(sandbox, child.pid, exe);
    if (left.length) console.warn(`[app] still running after the app was stopped, holding ${sandbox}: ${left.join(', ')}`);
  };

  try {
    await until(
      'DevTools (DevToolsActivePort)',
      30_000,
      async () => {
        port = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
        return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      },
      gone,
    );
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const b = browser;
    const page = await until(
      'the Nova page',
      20_000,
      async () => {
        for (const ctx of b.contexts())
          for (const p of ctx.pages()) if (p.url().includes('tauri.localhost') || (await p.title()) === 'Nova') return p;
        return undefined;
      },
      gone,
    );
    const consoleErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text().startsWith('Failed to load resource') ? `${m.text()} <${m.location().url}>` : m.text()); // that one does not say what
    });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    if (reload) await page.reload({ waitUntil: 'load' });
    return { app: { page, browser: b, pid: child.pid!, sandbox, consoleErrors, cdpPort: port }, stop };
  } catch (e) {
    // what the app had come to: the pages DevTools saw and the end of its log (no page contents)
    const pages = browser ? browser.contexts().flatMap((c) => c.pages().map((p) => p.url())) : [];
    const tail = logFiles(sandboxLogs(sandbox))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('')
      .split(/\r?\n/)
      .slice(-25)
      .join('\n');
    console.warn(`[app] did not start (DevTools port ${port}): pages ${JSON.stringify(pages)}\n${tail}`);
    await stop();
    throw e;
  }
}

/** Keeps one sandbox and one app per test file in this worker. */
class Host {
  private file?: string;
  private root?: string;
  private running?: { app: NovaApp; stop: () => Promise<void> };

  /** The sandbox for `file`; switching files ends the previous file's app and sandbox. */
  async sandbox(file: string): Promise<string> {
    if (this.file !== file) {
      await this.close();
      this.file = file;
      this.root = makeSandbox();
    }
    return this.root!;
  }

  async app(file: string): Promise<NovaApp> {
    const root = await this.sandbox(file);
    if (!this.running) this.running = await launchApp(root);
    return this.running.app;
  }

  async close() {
    const r = this.running;
    this.running = undefined;
    await r?.stop();
    if (this.root) await removeSandbox(this.root);
    this.root = this.file = undefined;
  }
}

/** On failure: a screenshot of the app and a copy of its log in the test's output folder. */
async function keepEvidence(app: NovaApp, info: TestInfo) {
  // Bounded: a WebView2 that cannot paint (window hidden, app hung) would otherwise hold the teardown.
  await app.page.screenshot({ path: info.outputPath('app.png'), timeout: 10_000 }).catch(() => {});
  // the page's own log (its last lines, also the ones not yet written to the file)
  const ring = await Promise.race([
    app.page.evaluate(() => (globalThis as any).eval('log').text() as string),
    sleep(5000).then(() => 'the page did not answer'),
  ]).catch((e) => String(e));
  fs.writeFileSync(info.outputPath('page-log.txt'), ring);
  for (const f of logFiles(sandboxLogs(app.sandbox))) fs.copyFileSync(f, info.outputPath(path.basename(f)));
}

export const appTest = base.extend<{ app: NovaApp; sandbox: string }, { novaHost: Host }>({
  novaHost: [
    async ({}, use) => {
      const host = new Host();
      await use(host);
      await host.close();
    },
    { scope: 'worker' },
  ],
  sandbox: async ({ novaHost }, use, info) => {
    await use(await novaHost.sandbox(info.file));
  },
  app: async ({ novaHost }, use, info) => {
    info.setTimeout(info.timeout + 60_000); // room for the app to start
    const app = await novaHost.app(info.file);
    await use(app);
    if (info.status !== info.expectedStatus) await keepEvidence(app, info);
  },
});
