/** Playwright reporter: writes each result to the memory (memory.mjs), with the code it ran on. Never fails a run. */
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changed, keep, note, snapshot } from './memory.mjs';

/** What a build reads: an edit to a doc while it runs does not matter. */
const BUILT = /^(page|src-tauri|lib|tools)\//;
const E2E = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Why a test failed: its first error and where. A second try wipes Playwright's own record of the first. */
export function why(result) {
  const e = result.error ?? result.errors?.[0], at = e?.location;
  const text = (e?.message ?? result.status ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim().slice(0, 1200);
  return at ? `${at.file.split(/[\\/]/).pop()}:${at.line}: ${text}` : text;
}

export default class Memory {
  printsToStdio() { return false; }
  onBegin(_config, suite) {
    this.start = Date.now();
    this.ready = new Set();
    try {
      this.snap = snapshot();
      // only a run that builds what it tests says something about this code
      this.builds = new Set(suite.allTests().map((t) => t.parent.project()?.name).filter((n) => /^build-/.test(n ?? '')));
    } catch { this.snap = null; }
  }
  onTestEnd(test, result) {
    try {
      const [, project, file, ...titles] = test.titlePath();
      if (this.builds?.has(project)) {
        // edited while it was being built: nobody knows which version was tested
        if (result.status === 'passed' && !changed(this.snap, snapshot()).some((f) => BUILT.test(f))) { keep(this.snap); this.ready.add(project.slice(6)); }
        return;
      }
      if (!this.ready.has(project) || result.status === 'interrupted') return;
      const skip = result.status === 'skipped' && test.annotations.concat(result.annotations ?? []).some((a) => a.type === 'skip' || a.type === 'fixme');
      if (result.status === 'skipped' && !skip) return;
      const ok = skip || result.status === test.expectedStatus;
      if (ok && this.edited(test.location.file)) return;
      note({ k: `${project}|${file.replace(/\\/g, '/')}|${titles.join(' > ')}`, s: this.snap.id, ok, ms: result.duration, run: process.env.NOVA_E2E_RUN, ...(skip && { skip }), ...(!ok && { err: why(result) }) });
    } catch { /* the memory is a help, never a reason to fail */ }
  }
  edited(spec) {
    const dir = join(E2E, 'fixtures');
    return [spec, ...readdirSync(dir).map((f) => join(dir, f))].some((f) => statSync(f).mtimeMs > this.start);
  }
}
