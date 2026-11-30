<#
  Builds two Lively packages in signalwall/dist:
    signalwall-local.zip   full wallpaper inside the zip (most reliable; uses Lively's Windows now-playing hook)
    signalwall-remote.zip  tiny launcher that redirects to your droplet URL (one copy of the code to update)
  Usage:
    ./tools/package-lively.ps1 -RemoteUrl https://wall.example.com/
  Then drag the zip onto Lively (or + > Browse) to install.
#>
param(
  [string]$RemoteUrl = 'https://wall.example.com/'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src  = Join-Path $root 'wallpaper'
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null

# --- local package: zip the wallpaper folder contents (LivelyInfo.json must be at the zip root)
$local = Join-Path $dist 'signalwall-local.zip'
if (Test-Path $local) { Remove-Item $local -Force }
Compress-Archive -Path (Join-Path $src '*') -DestinationPath $local
Write-Host "built $local"

# --- remote launcher package
$tmp = Join-Path $dist 'remote-tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item (Join-Path $src 'LivelyInfo.json'), (Join-Path $src 'LivelyProperties.json') $tmp
$info = Get-Content (Join-Path $tmp 'LivelyInfo.json') -Raw | ConvertFrom-Json
$info.Title = 'SIGNAL//WALL (remote)'
$info | ConvertTo-Json | Set-Content (Join-Path $tmp 'LivelyInfo.json')
$safeUrl = $RemoteUrl.Replace("'", "%27")
@"
<!doctype html>
<meta charset="utf-8">
<title>Signal Wall launcher</title>
<style>html,body{margin:0;height:100%;background:#06080e}</style>
<script>
  // Lively runs its hooks (livelyCurrentTrack, livelyAudioListener, livelyPropertyListener...) on whatever
  // document is loaded, so after this redirect the hosted page should receive them. Verify on first install.
  location.replace('$safeUrl' + location.search);
</script>
"@ | Set-Content (Join-Path $tmp 'index.html')
$remote = Join-Path $dist 'signalwall-remote.zip'
if (Test-Path $remote) { Remove-Item $remote -Force }
Compress-Archive -Path (Join-Path $tmp '*') -DestinationPath $remote
Remove-Item $tmp -Recurse -Force
Write-Host "built $remote  ->  $RemoteUrl"
