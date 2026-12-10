import fs from 'node:fs';
import { launchApp } from '../fixtures/app';
import { APP_EXE } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';
import { expect, test } from '../fixtures';
import { summarize, tree } from './procs';

/** HELM_E2E_EXE: a ready build to measure (a release one, for real numbers); otherwise the debug test build. */
const EXE = process.env.HELM_E2E_EXE || APP_EXE;

/**
 * Item 7 of docs/ROADMAP.md, measured: what stays alive after the first use of Spotlight, the Control
 * center and a preview. After each step (and a 3 s pause) it records the page's elements, all live DOM nodes (also those
 * kept outside the document), the event listeners, the JS heap in
 * use and the private memory of WebView2; at the end it forces a garbage collection, so what is left then
 * is kept, not garbage. Run alone on a release build:
 *
 *   $env:HELM_E2E_EXE = "<release build>\helm.exe"; cd e2e; npx playwright test --project=perf perf/first-use.spec.ts --workers=1
 *
 * The results print to the console and go to first-use.json in the test's output folder.
 */
test('memory and DOM nodes after first use of Spotlight, the Control center and a preview', { tag: '@perf' }, async ({}, info) => {
  test.setTimeout(180_000);
  const root = makeSandbox();
  const { app, stop } = await launchApp(root, {}, [], EXE);
  const steps: Record<string, unknown>[] = [];
  try {
    const { page } = app;
    const ev = <T = unknown>(e: string) => page.evaluate((x) => (globalThis as any).eval(x), e) as Promise<T>;
    const cdp = await page.context().newCDPSession(page);
    await expect.poll(() => ev<boolean>('typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);

    const sample = async (step: string, wait = 3000) => {
      if (wait) await page.waitForTimeout(wait);
      const domNodes = await ev<number>('document.getElementsByTagName("*").length');
      // All live DOM nodes, also those kept outside the document (STRESS.md counted about 49,000 of those)
      const counters = (await cdp.send('Memory.getDOMCounters')) as { nodes: number; jsEventListeners: number };
      const heap = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number; totalSize: number };
      const w = summarize(tree(app.pid)).webview2;
      steps.push({
        step,
        domNodes,
        liveNodes: counters.nodes,
        listeners: counters.jsEventListeners,
        jsHeapUsedMB: +(heap.usedSize / 2 ** 20).toFixed(1),
        webview2Processes: w?.count ?? 0,
        webview2PrivateMB: +(w?.privMB ?? 0).toFixed(1),
      });
    };

    await sample('start');
    await ev('spOpen("names",{now:true});true');
    await expect(page.locator('.spot.on')).toBeVisible();
    await sample('Spotlight open');
    await ev('spClose(true);true');
    await sample('Spotlight closed');

    await ev('ccOpen("machine",true);true');
    await expect(page.locator('.prefs.ccs')).toBeVisible();
    await sample('Control center open');
    await ev('ccClose(true);true');
    await sample('Control center closed');

    await ev('openPreview({});true');
    await expect.poll(() => ev<number>("tiles.filter(t=>t.kind==='preview').length")).toBe(1);
    await sample('preview open');
    await ev("tiles.filter(t=>t.kind==='preview').forEach(t=>closeTile(t,false));true");
    await sample('preview closed');

    await cdp.send('HeapProfiler.collectGarbage');
    await sample('after a forced GC');
  } finally {
    console.log(JSON.stringify(steps, null, 2));
    fs.writeFileSync(info.outputPath('first-use.json'), JSON.stringify(steps, null, 2));
    await stop();
    await removeSandbox(root);
  }
});
