import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { APP_EXE } from './paths';

/**
 * The Windows clipboard from the tests, through Windows PowerShell 5.1 (its
 * Windows Forms clipboard knows file lists; PowerShell 7's cmdlets only do text).
 * Values go in through an environment variable, never through the command line.
 * What the tests put there is marked so Windows clipboard history and cloud
 * clipboard leave it out.
 *
 * Every program that watches the clipboard (Explorer, clipboard history, Ditto,
 * graphics and remote-desktop tools) opens it for a moment after each change,
 * and Windows Forms gives up after 1 s ("Requested Clipboard operation did not
 * succeed"). Only that error is tried again, for up to 10 s; if it still fails,
 * the error names the program that has the clipboard open.
 */
function ps(script: string, data: unknown = null): string {
  const end = Date.now() + 10_000;
  for (;;) {
    try {
      return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, HELM_CLIP: JSON.stringify(data) },
      }).trim();
    } catch (e: any) {
      if (!/Requested Clipboard operation did not succeed/.test(String(e?.stderr))) throw e;
      if (Date.now() > end) throw new Error(`The clipboard stayed busy for 10 s (open by: ${clipboardHolder()}).\n${e.message}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); // a synchronous pause
    }
  }
}

/** The program that has the clipboard open right now, if Windows can tell. */
function clipboardHolder(): string {
  try {
    return execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -Namespace HelmE2E -Name Clip -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetOpenClipboardWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);';` +
          `$h=[HelmE2E.Clip]::GetOpenClipboardWindow();if($h -eq [IntPtr]::Zero){'nobody it can name'}else{$p=0;[void][HelmE2E.Clip]::GetWindowThreadProcessId($h,[ref]$p);(Get-Process -Id $p).ProcessName+' ('+$p+')'}`,
      ],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
  } catch {
    return 'unknown';
  }
}

const PRE =
  `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$in=$env:HELM_CLIP|ConvertFrom-Json;` +
  `$d=New-Object System.Windows.Forms.DataObject;` +
  `function Put{$d.SetData('ExcludeClipboardContentFromMonitorProcessing',(New-Object System.IO.MemoryStream(,[byte[]](0,0,0,0))));[System.Windows.Forms.Clipboard]::SetDataObject($d,$true)};`;

/** Files on the clipboard, the way Explorer puts them there (cut sets Preferred DropEffect to move). */
export function setClipFiles(paths: string[], cut = false) {
  ps(
    PRE +
      `$f=New-Object System.Collections.Specialized.StringCollection;foreach($p in $in.paths){[void]$f.Add($p)};$d.SetFileDropList($f);` +
      `$e=if($in.cut){2}else{5};$d.SetData('Preferred DropEffect',(New-Object System.IO.MemoryStream(,[byte[]]($e,0,0,0))));Put`,
    { paths, cut },
  );
}

/** What Explorer would paste: the file list and whether it was cut. */
export function getClipFiles(): { paths: string[]; cut: boolean } {
  const out = ps(
    PRE +
      `$o=[System.Windows.Forms.Clipboard]::GetDataObject();$paths=@();$cut=$false;` +
      `if($o -and $o.GetDataPresent('FileDrop')){$paths=@([System.Windows.Forms.Clipboard]::GetFileDropList())};` +
      `$m=if($o){$o.GetData('Preferred DropEffect')};if($m){$b=New-Object byte[] 4;[void]$m.Read($b,0,4);$cut=($b[0] -band 2) -ne 0};` +
      `ConvertTo-Json -Compress @{paths=@($paths);cut=$cut}`,
  );
  const r = JSON.parse(out);
  return { paths: [].concat(r.paths ?? []), cut: !!r.cut };
}

export function setClipText(text: string) {
  ps(PRE + `$d.SetText($in.text);Put`, { text });
}

export function clearClip() {
  ps(PRE + `[System.Windows.Forms.Clipboard]::Clear()`);
}

/** A 3 x 2 image with a red pixel at (1,1), plus HTML and text: content the file-list helpers do not know. */
export function setClipImageAndHtml(marker: string) {
  ps(
    PRE +
      `$b=New-Object System.Drawing.Bitmap 3,2;$b.SetPixel(1,1,[System.Drawing.Color]::Red);$d.SetImage($b);` +
      `$h='<html><body><!--StartFragment--><b>'+$in.m+'</b><!--EndFragment--></body></html>';` +
      `$hd='Version:0.9'+[char]13+[char]10+'StartHTML:0000000000'+[char]13+[char]10+'EndHTML:0000000000'+[char]13+[char]10+'StartFragment:0000000000'+[char]13+[char]10+'EndFragment:0000000000'+[char]13+[char]10;` +
      `$d.SetData('HTML Format',$hd+$h);$d.SetText($in.m);Put`,
    { m: marker },
  );
}

/** Only a picture on the clipboard (a screenshot): 3 x 2, pixel (1,1) red, no text. */
export function setClipImage() {
  ps(PRE + `$b=New-Object System.Drawing.Bitmap 3,2;$b.SetPixel(1,1,[System.Drawing.Color]::Red);$d.SetImage($b);Put`, {});
}

/** Image size and the color of pixel (1,1), whether the HTML holds `marker`, and the text. */
export function getClipImageAndHtml(marker: string): { image: string; html: boolean; text: string } {
  return JSON.parse(
    ps(
      PRE +
        `$i=[System.Windows.Forms.Clipboard]::GetImage();$o=[System.Windows.Forms.Clipboard]::GetDataObject();` +
        `$h=if($o){[string]$o.GetData('HTML Format')}else{''};` +
        `ConvertTo-Json -Compress @{image=$(if($i){''+$i.Width+'x'+$i.Height+' '+$i.GetPixel(1,1).Name}else{'none'});html=$h.Contains($in.m);text=[System.Windows.Forms.Clipboard]::GetText()}`,
      { m: marker },
    ),
  );
}

/**
 * Keeps the user's whole clipboard (every memory-based format: text, images,
 * HTML, RTF, files...) in a small helper process while the tests run, and puts
 * it back at the end. The helper is the app in its test-only keeper mode
 * (`helm.exe --e2e-clip-keeper` with HELM_E2E=1); nothing is written to disk.
 * If the clipboard could not be saved, nothing is put back (better than wiping it).
 */
export class ClipKeeper {
  private child?: ChildProcess;
  private out = '';
  private exited?: Promise<number | null>;

  static async start(): Promise<ClipKeeper> {
    const k = new ClipKeeper();
    await k.begin();
    return k;
  }

  private async begin() {
    const child = spawn(APP_EXE, ['--e2e-clip-keeper'], {
      env: { ...process.env, HELM_E2E: '1' },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    this.child = child;
    this.exited = new Promise((r) => child.on('exit', (code) => r(code)));
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (s: string) => (this.out += s));
    const end = Date.now() + 15_000;
    while (!/^ready/m.test(this.out)) {
      if (/^save failed/m.test(this.out) || child.exitCode !== null) {
        console.warn(`[clipboard] could not save your clipboard, so it will not be put back: ${this.out.trim()}`);
        this.child = undefined;
        return;
      }
      if (Date.now() > end) throw new Error('the clipboard keeper did not start');
      await new Promise((r) => setTimeout(r, 50));
    }
    const skipped = /^skipped: (.*)$/m.exec(this.out);
    if (skipped) console.warn(`[clipboard] these clipboard formats cannot be kept and will be lost: ${skipped[1]}`);
  }

  /** Puts the saved clipboard back and ends the helper. */
  async restore() {
    const child = this.child;
    if (!child) return;
    this.child = undefined;
    child.stdin!.end('restore\n');
    const code = await Promise.race([this.exited!, new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 15_000))]);
    if (code === 'timeout') child.kill();
    if (code !== 0) console.warn(`[clipboard] could not put your clipboard back: ${this.out.trim()}`);
  }
}
