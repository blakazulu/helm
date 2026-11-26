# Wraps helm.html the way the artifact host serves it (doctype + utf-8 + viewport)
# and writes the result to -Out. Default: dist/index.html (the Tauri frontendDist).
# A relative -Out is resolved against the repo root, not the current folder.
param([string]$Out = 'dist/index.html')
$root = Split-Path $PSScriptRoot -Parent
if (-not [System.IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $root $Out }
$dir = Split-Path $Out -Parent
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
$src  = Get-Content (Join-Path $root 'helm.html') -Raw -Encoding utf8
$head = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>'
Set-Content $Out ($head + $src + '</body></html>') -Encoding utf8NoBOM
"Built $Out"
