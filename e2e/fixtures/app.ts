import { test as base, chromium, type Browser, type Page, type TestInfo } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { APP_EXE, logFiles, sandboxLogs } from './paths';
import { makeSandbox, removeSandbox } from './sandbox';

/** The running app, connected over the Chrome DevTools Protocol. */
export type HelmApp = {
  /** The Helm page inside the app's WebView2. */
  page: Page;
  browser: Browser;
  pid: number;
  /** The sandbox folder the app uses as its root (HELM_E2E_ROOT). */
  sandbox: string;
  /** Console errors and uncaught page errors since the page (re)loaded under test. */
  consoleErrors: string[];
};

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

/** Kills the app and everything it started (WebView2, shells). */
function killTree(child: ChildProcess) {
  if (child.pid && child.exitCode === null) {
    try {
      execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true });
    } catch {
      // already gone
    }
  }
}

/**
 * Ends WebView2 processes still using the sandbox's browser data. When the app
 * closes itself (a test presses its close button), its WebView2 processes are
 * no longer its children, so killTree cannot reach them, and they can hold the
 * sandbox for several seconds.
 */
function killStrayWebViews(sandbox: string) {
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | ` +
          `Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($env:HELM_SANDBOX.ToLower()) } | ` +
          `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ],
      { stdio: 'ignore', windowsHide: true, env: { ...process.env, HELM_SANDBOX: sandbox } },
    );
  } catch {
    // none left
  }
}

/**
 * Starts the debug build in sandbox mode on `sandbox` and connects to its WebView2.
 * `extraEnv` adds variables for one launch (test switches such as HELM_E2E_ADMIN_DECLINED),
 * `args` command-line arguments (such as Helm's own `--deelevate-failed`), `exe` another build
 * of the app (only the performance run uses one).
 * The page is reloaded once with listeners attached, so console errors from
 * startup are caught too.
 */
export async function launchApp(
  sandbox: string,
  extraEnv: Record<string, string> = {},
  args: string[] = [],
  exe: string = APP_EXE,
): Promise<{ app: HelmApp; stop: () => Promise<void> }> {
  if (!fs.existsSync(exe)) throw new Error(`No app build at ${exe}. The build-app setup project makes it.`);
  const port = await freePort();
  const child = spawn(exe, args, {
    env: {
      ...process.env,
      HELM_E2E: '1',
      HELM_E2E_ROOT: sandbox,
      ...extraEnv,
      // Keep drawing while other windows cover the app: an occluded WebView2 stops
      // requestAnimationFrame, and Helm opens menus and windows on the next frame.
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: [
        `--remote-debugging-port=${port}`,
        '--disable-features=CalculateNativeWinOcclusion',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
      ].join(' '),
    },
    stdio: 'ignore',
  });
  let exited = false;
  child.on('exit', () => (exited = true));
  const gone = () => (exited || child.exitCode !== null ? `the app exited during startup (code ${child.exitCode})` : undefined);

  let browser: Browser | undefined;
  const stop = async () => {
    await browser?.close().catch(() => {});
    killTree(child);
    await until('the app to exit', 15_000, async () => exited || child.exitCode !== null).catch(() => {});
  };

  try {
    await until(
      `DevTools on port ${port}`,
      30_000,
      async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok,
      gone,
    );
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const b = browser;
    const page = await until(
      'the Helm page',
      20_000,
      async () => {
        for (const ctx of b.contexts())
          for (const p of ctx.pages()) if (p.url().includes('tauri.localhost') || (await p.title()) === 'Helm') return p;
        return undefined;
      },
      gone,
    );
    const consoleErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    await page.reload({ waitUntil: 'load' });
    return { app: { page, browser: b, pid: child.pid!, sandbox, consoleErrors }, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}

/** Keeps one sandbox and one app per test file in this worker. */
class Host {
  private file?: string;
  private root?: string;
  private running?: { app: HelmApp; stop: () => Promise<void> };

  /** The sandbox for `file`; switching files ends the previous file's app and sandbox. */
  async sandbox(file: string): Promise<string> {
    if (this.file !== file) {
      await this.close();
      this.file = file;
      this.root = makeSandbox();
    }
    return this.root!;
  }

  async app(file: string): Promise<HelmApp> {
    const root = await this.sandbox(file);
    if (!this.running) this.running = await launchApp(root);
    return this.running.app;
  }

  async close() {
    const r = this.running;
    this.running = undefined;
    await r?.stop();
    if (this.root) {
      killStrayWebViews(this.root);
      removeSandbox(this.root);
    }
    this.root = this.file = undefined;
  }
}

/** On failure: a screenshot of the app and a copy of its log in the test's output folder. */
async function keepEvidence(app: HelmApp, info: TestInfo) {
  // Bounded: a WebView2 that cannot paint (window hidden, app hung) would otherwise hold the teardown.
  await app.page.screenshot({ path: info.outputPath('app.png'), timeout: 10_000 }).catch(() => {});
  for (const f of logFiles(sandboxLogs(app.sandbox))) fs.copyFileSync(f, info.outputPath(path.basename(f)));
}

export const appTest = base.extend<{ app: HelmApp; sandbox: string }, { helmHost: Host }>({
  helmHost: [
    async ({}, use) => {
      const host = new Host();
      await use(host);
      await host.close();
    },
    { scope: 'worker' },
  ],
  sandbox: async ({ helmHost }, use, info) => {
    await use(await helmHost.sandbox(info.file));
  },
  app: async ({ helmHost }, use, info) => {
    info.setTimeout(info.timeout + 60_000); // room for the app to start
    const app = await helmHost.app(info.file);
    await use(app);
    if (info.status !== info.expectedStatus) await keepEvidence(app, info);
  },
});
