# Wraps helm.html in a full document (doctype + utf-8 + viewport)
# and writes the result to -Out. Default: dist/index.html (the Tauri frontendDist).
# The page loads lib/ from its own folder, so a page written elsewhere gets a fresh copy of it.
# A relative -Out is resolved against the repo root, not the current folder.
param([string]$Out = 'dist/index.html')
$root = Split-Path $PSScriptRoot -Parent
if (-not [System.IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $root $Out }
$dir = Split-Path $Out -Parent
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
$src  = Get-Content (Join-Path $root 'helm.html') -Raw -Encoding utf8
$head = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>'
Set-Content $Out ($head + $src + '</body></html>') -Encoding utf8NoBOM
$lib = Join-Path $root 'lib'
$libOut = Join-Path $dir 'lib'
if ([System.IO.Path]::GetFullPath($libOut) -ne [System.IO.Path]::GetFullPath($lib)) {
  New-Item -ItemType Directory -Force $libOut | Out-Null
  Copy-Item (Join-Path $lib '*') $libOut -Recurse -Force -ErrorAction Stop
}
"Built $Out"
