import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

/**
 * Explorer's own Copy, Cut and Paste, without clicking Explorer: a Windows
 * PowerShell process asks the shell for the items' context menu and invokes
 * its "copy", "cut" or "paste" verb (explorer.cs), the code Explorer runs for
 * its menu. Copy and cut put the shell's real data object on the clipboard
 * (delay-rendered, with Shell IDList Array, Preferred DropEffect and the rest)
 * and the process stays its owner, like Explorer, until `end()`.
 * Paths go in through an environment variable, never the command line.
 */
export class ExplorerVerb {
  private out = '';
  private exited: Promise<void>;
  private constructor(private child: ChildProcess) {
    this.exited = new Promise((r) => child.on('exit', () => r()));
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (s: string) => (this.out += s));
  }

  /** Runs `verb` ("copy" or "cut" on files of one folder, "paste" on one folder) and waits until it returned. */
  static async run(verb: 'copy' | 'cut' | 'paste', paths: string[]): Promise<ExplorerVerb> {
    const cs = path.join(__dirname, 'explorer.cs').replace(/'/g, "''");
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-Command',
        `Add-Type -Path '${cs}'; exit [HelmExplorer]::Run($env:HELM_VERB, [string[]]@($env:HELM_PATHS | ConvertFrom-Json))`,
      ],
      { env: { ...process.env, HELM_VERB: verb, HELM_PATHS: JSON.stringify(paths) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    let err = '';
    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (s: string) => (err += s));
    const v = new ExplorerVerb(child);
    const end = Date.now() + 30_000;
    while (!/^(done|error)/m.test(v.out)) {
      if (child.exitCode !== null) throw new Error(`Explorer ${verb} ended early: ${v.out} ${err}`.trim());
      if (Date.now() > end) {
        child.kill();
        throw new Error(`Explorer ${verb} did not answer: ${v.out} ${err}`.trim());
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    if (/^error/m.test(v.out)) {
      await v.end();
      throw new Error(`Explorer ${verb}: ${v.out.trim()}`);
    }
    return v;
  }

  /** Ends the process (for copy and cut: Explorer letting go of the clipboard). */
  async end() {
    this.child.stdin!.end();
    await Promise.race([this.exited, new Promise((r) => setTimeout(r, 10_000))]);
    if (this.child.exitCode === null) this.child.kill();
  }
}
