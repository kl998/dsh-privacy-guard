# Copies the runtime files from the local install into this release directory,
# so the plugin code has exactly one authoring place until the repo takes over.
$ErrorActionPreference = 'Stop'

$source = 'D:\DeepSeek Harness\office\privacy-guard'
if (-not (Test-Path -LiteralPath $source)) {
  throw "Source package not found: $source — edit `$source at the top of this script."
}

Copy-Item -LiteralPath (Join-Path $source 'index.js') -Destination (Join-Path $PSScriptRoot 'index.js') -Force
Copy-Item -LiteralPath (Join-Path $source 'icon.svg') -Destination (Join-Path $PSScriptRoot 'icon.svg') -Force

$localeDestination = Join-Path $PSScriptRoot 'locale'
New-Item -ItemType Directory -Force -Path $localeDestination | Out-Null
Copy-Item -Path (Join-Path $source 'locale\*.json') -Destination $localeDestination -Force

Write-Host "Synced index.js, icon.svg and locale/*.json from $source"
Write-Host 'Next: node --check index.js, then npm pack --dry-run to inspect the published file list.'
