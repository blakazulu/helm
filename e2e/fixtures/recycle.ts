import { execFileSync } from 'node:child_process';

/**
 * Takes the items deleted from `folder` whose names start with `stem` out of
 * the Recycle Bin for good, and says how many there were. Only items deleted
 * from that (throwaway) folder are touched, never anything else in the bin.
 * Through Windows PowerShell and Shell.Application (the bin is namespace 10);
 * values go in through environment variables.
 */
export function takeFromRecycleBin(folder: string, stem: string): number {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ErrorActionPreference='Stop';$bin=(New-Object -ComObject Shell.Application).Namespace(10);$n=0;` +
        `foreach($it in @($bin.Items())){` +
        `$from=[string]$it.ExtendedProperty('System.Recycle.DeletedFrom');` +
        `if($from.TrimEnd('\\') -ne $env:HELM_FROM.TrimEnd('\\')){continue};` +
        `$r=[string]$it.Path;$leaf=Split-Path $r -Leaf;` +
        `if(-not $leaf.StartsWith('$R')){continue};` +
        `if(-not ([string]$it.Name).StartsWith($env:HELM_STEM)){continue};` +
        `$i=Join-Path (Split-Path $r -Parent) ('$I'+$leaf.Substring(2));` +
        `Remove-Item -LiteralPath $r -Recurse -Force;if(Test-Path -LiteralPath $i){Remove-Item -LiteralPath $i -Force};$n++};$n`,
    ],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, HELM_FROM: folder, HELM_STEM: stem } },
  );
  return Number(out.trim());
}
