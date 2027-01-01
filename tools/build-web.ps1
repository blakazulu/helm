# Wraps the page (the part files under page/, joined by tools/stitch.mjs) in a full document (doctype + utf-8 + viewport)
# and writes the result to -Out. Default: dist/index.html (the Tauri frontendDist).
# The page loads lib/ from its own folder, so a page written elsewhere gets a fresh copy of it.
# A relative -Out is resolved against the repo root, not the current folder.
param([string]$Out = 'dist/index.html')
$root = Split-Path $PSScriptRoot -Parent
if (-not [System.IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $root $Out }
$dir = Split-Path $Out -Parent
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node is needed to build the page' }
& node (Join-Path $PSScriptRoot 'drift-file.mjs')
if ($LASTEXITCODE -ne 0) { throw 'The built file of Drift is old (see the message above)' }
$tmp = [System.IO.Path]::GetTempFileName()
try {
  & node (Join-Path $PSScriptRoot 'stitch.mjs') --out $tmp
  if ($LASTEXITCODE -ne 0) { throw 'Could not stitch the page from page/ (see the message above)' }
  $src = [System.IO.File]::ReadAllText($tmp, [System.Text.UTF8Encoding]::new($false))
} finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
$head = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>'
Set-Content $Out ($head + $src + '</body></html>') -Encoding utf8NoBOM
$lib = Join-Path $root 'lib'
$libOut = Join-Path $dir 'lib'
if ([System.IO.Path]::GetFullPath($libOut) -ne [System.IO.Path]::GetFullPath($lib)) {
  New-Item -ItemType Directory -Force $libOut | Out-Null
  Copy-Item (Join-Path $lib '*') $libOut -Recurse -Force -ErrorAction Stop
}
"Built $Out"
