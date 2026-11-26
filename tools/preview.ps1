# Builds _preview.html: helm.html wrapped the way the artifact host serves it
# (doctype + utf-8), so it renders correctly from a local server.
# Then serve the folder (python -m http.server 5517) and open http://localhost:5517/_preview.html
$root = Split-Path $PSScriptRoot -Parent
$src  = Get-Content (Join-Path $root 'helm.html') -Raw -Encoding utf8
$head = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>'
Set-Content (Join-Path $root '_preview.html') ($head + $src + '</body></html>') -Encoding utf8NoBOM
'Built _preview.html'
