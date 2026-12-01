<#
  Builds the Lively package: dist/SIGNAL-WALL.zip
  (the contents of wallpaper/, with LivelyInfo.json at the zip root, which is what Lively expects).

  Usage (from the repo folder):
    .\tools\package-lively.ps1
  Then drag dist\SIGNAL-WALL.zip onto the Lively window.

  Releases are built the same way by .github/workflows/release.yml when a version tag is pushed.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src  = Join-Path $root 'wallpaper'
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null

$zip = Join-Path $dist 'SIGNAL-WALL.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
# the settings page is Mac-only (Lively has its own Customise panel)
$stage = Join-Path $dist 'lively-stage'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
Copy-Item $src $stage -Recurse
Remove-Item (Join-Path $stage 'settings.html'), (Join-Path $stage 'js/settings.js') -ErrorAction SilentlyContinue
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
Remove-Item $stage -Recurse -Force
Write-Host "Built $zip"
Write-Host "Install: drag it onto the Lively Wallpaper window (or + Add Wallpaper > Browse)."
