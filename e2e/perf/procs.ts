import { execFileSync } from 'node:child_process';
import os from 'node:os';

/** Process numbers for the perf tests: helm.exe, its WebView2 processes and the shells, by process tree. */

export type Proc = { pid: number; ppid: number; name: string; cpu100ns: number; privBytes: number; kind: string };

export function processes(): Proc[] {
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
export function tree(appPid: number): Proc[] {
  const all = processes();
  const root = all.find((p) => p.pid === appPid);
  if (!root) return [];
  const found = [root];
  for (let i = 0; i < found.length; i++)
    for (const p of all) if (p.ppid === found[i].pid && !found.some((f) => f.pid === p.pid)) found.push(p);
  return found;
}

export const group = (p: Proc) =>
  /^helm\.exe$/i.test(p.name) ? 'helm' : /^msedgewebview2\.exe$/i.test(p.name) ? 'webview2' : 'shells';

export function summarize(procs: Proc[]) {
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
export function cpuPercent(a: Proc[], b: Proc[], seconds: number) {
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
