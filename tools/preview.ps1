# Builds _preview.html: helm.html wrapped in a full document (doctype + utf-8)
# (doctype + utf-8), so it renders correctly from a local server.
# Then serve the folder (python -m http.server 5517) and open http://localhost:5517/_preview.html
& (Join-Path $PSScriptRoot 'build-web.ps1') -Out '_preview.html' | Out-Null
'Built _preview.html'
