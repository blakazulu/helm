import { execFileSync } from 'node:child_process';

/**
 * The Windows clipboard from the tests, through Windows PowerShell 5.1 (its
 * Windows Forms clipboard knows file lists; PowerShell 7's cmdlets only do text).
 * Values go in through an environment variable, never through the command line.
 */
function ps(script: string, data: unknown = null): string {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, HELM_CLIP: JSON.stringify(data) },
  }).trim();
}

const PRE = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms;$in=$env:HELM_CLIP|ConvertFrom-Json;`;

/** Files on the clipboard, the way Explorer puts them there (cut sets Preferred DropEffect to move). */
export function setClipFiles(paths: string[], cut = false) {
  ps(
    PRE +
      `$d=New-Object System.Windows.Forms.DataObject;$f=New-Object System.Collections.Specialized.StringCollection;` +
      `foreach($p in $in.paths){[void]$f.Add($p)};$d.SetFileDropList($f);` +
      `$e=if($in.cut){2}else{5};$d.SetData('Preferred DropEffect',(New-Object System.IO.MemoryStream(,[byte[]]($e,0,0,0))));` +
      `[System.Windows.Forms.Clipboard]::SetDataObject($d,$true)`,
    { paths, cut },
  );
}

/** What Explorer would paste: the file list and whether it was cut. */
export function getClipFiles(): { paths: string[]; cut: boolean } {
  const out = ps(
    PRE +
      `$d=[System.Windows.Forms.Clipboard]::GetDataObject();$paths=@();$cut=$false;` +
      `if($d -and $d.GetDataPresent('FileDrop')){$paths=@([System.Windows.Forms.Clipboard]::GetFileDropList())};` +
      `$m=if($d){$d.GetData('Preferred DropEffect')};if($m){$b=New-Object byte[] 4;[void]$m.Read($b,0,4);$cut=($b[0] -band 2) -ne 0};` +
      `ConvertTo-Json -Compress @{paths=@($paths);cut=$cut}`,
  );
  const r = JSON.parse(out);
  return { paths: [].concat(r.paths ?? []), cut: !!r.cut };
}

export function setClipText(text: string) {
  ps(PRE + `[System.Windows.Forms.Clipboard]::SetText($in.text)`, { text });
}

export function clearClip() {
  ps(PRE + `[System.Windows.Forms.Clipboard]::Clear()`);
}

type Saved = { kind: 'files'; paths: string[]; cut: boolean } | { kind: 'text'; text: string } | { kind: 'none' };

/** The user's clipboard before the tests (text or files; anything else cannot be kept). */
export function saveClip(): Saved {
  try {
    const f = getClipFiles();
    if (f.paths.length) return { kind: 'files', ...f };
    const t = ps(PRE + `if([System.Windows.Forms.Clipboard]::ContainsText()){ConvertTo-Json -Compress @{t=[System.Windows.Forms.Clipboard]::GetText()}}`);
    if (t) return { kind: 'text', text: JSON.parse(t).t };
  } catch {
    // nothing we can keep
  }
  return { kind: 'none' };
}

/** Puts the saved clipboard back, so no test files are left on it. */
export function restoreClip(s: Saved) {
  try {
    if (s.kind === 'files') setClipFiles(s.paths, s.cut);
    else if (s.kind === 'text') setClipText(s.text);
    else clearClip();
  } catch {
    // best effort
  }
}
