# Watchdog of the local Harness stack: NW web (:3081), Telegram bot (:8767),
# TZ control 2 demo (:8766) and the new TZ assistant interface (:8770), plus
# their cloudflared tunnels. Called by the "Harness stack watchdog" scheduled
# task every 5 minutes and at logon; safe to run manually. Each missing
# component is started with its usual launcher in a hidden console; running
# components are left untouched.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root 'logs'
[IO.Directory]::CreateDirectory($logDir) | Out-Null
$logFile = Join-Path $logDir 'stack-watchdog.log'
$emptyStdin = Join-Path $env:TEMP 'dsh-watchdog-empty-stdin.txt'
if (-not (Test-Path -LiteralPath $emptyStdin)) { [IO.File]::WriteAllText($emptyStdin, '') }
$env:PATH = (Join-Path $root '.tools\node') + ';' + $env:PATH
# The hidden watchdog restart must not pop a browser window on the desktop.
$env:TZ_DEMO_NO_BROWSER = '1'

function Log([string]$message) {
  Add-Content -LiteralPath $logFile -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $message) -Encoding UTF8
}
function Test-Listen([int]$port) {
  [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1)
}
function Has-Process([string]$pattern) {
  [bool](Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like $pattern } | Select-Object -First 1)
}
function Wait-Port([int]$port, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Listen $port) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return (Test-Listen $port)
}
function Start-BatchHidden([string]$batPath, [string]$argLine, [string]$name) {
  $out = Join-Path $logDir ('watchdog-' + $name + '.log')
  $err = Join-Path $logDir ('watchdog-' + $name + '.err.log')
  $inner = '"' + $batPath + '"'
  if ($argLine) { $inner += ' ' + $argLine }
  $cmdLine = '/d /c "' + $inner + '"'
  Start-Process -FilePath $env:ComSpec -ArgumentList $cmdLine -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardInput $emptyStdin -RedirectStandardOutput $out -RedirectStandardError $err | Out-Null
}
function Start-NodeHidden([string]$scriptPath, [string]$argLine, [string]$name) {
  $out = Join-Path $logDir ('watchdog-' + $name + '.log')
  $err = Join-Path $logDir ('watchdog-' + $name + '.err.log')
  $node = Join-Path $root '.tools\node\node.exe'
  if (-not (Test-Path -LiteralPath $node)) { $node = 'node.exe' }
  $line = '"' + $scriptPath + '"'
  if ($argLine) { $line += ' ' + $argLine }
  Start-Process -FilePath $node -ArgumentList $line -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardInput $emptyStdin -RedirectStandardOutput $out -RedirectStandardError $err | Out-Null
}

$nwStarted = $false
if (-not (Test-Listen 3081)) {
  # A hung dsh web process without its port would block the relaunch; clear it first.
  Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*client-north-waterfront.patch.yml*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Log 'NW 3081: down -> starting dsh-web-north-waterfront.cmd start'
  Start-BatchHidden (Join-Path $root 'dsh-web-north-waterfront.cmd') 'start' 'nw-site'
  $nwStarted = $true
  if (Wait-Port 3081 45) { Log 'NW 3081: started' } else { Log 'NW 3081: did not start in 45s' }
}
if ((Test-Listen 3081) -and -not (Has-Process '*config-north-waterfront*') -and -not (Has-Process '*tunnel.mjs*run north-waterfront*')) {
  Log 'tunnel north-waterfront: down -> starting'
  Start-NodeHidden (Join-Path $root 'tunnel.mjs') 'run north-waterfront' 'tunnel-nw'
}

if (-not (Test-Listen 8766)) {
  # TZ.bat stops stale serve/supervise processes of this demo and starts a clean one.
  Log 'TZ demo 8766: down -> starting TZ.bat'
  Start-BatchHidden (Join-Path $root 'TZ.bat') '' 'tz-demo'
  if (Wait-Port 8766 45) { Log 'TZ demo 8766: started' } else { Log 'TZ demo 8766: did not start in 45s' }
}
if (-not (Test-Listen 8770)) {
  # TZ-assistant.bat stops the stale experimental server and starts a clean one.
  Log 'TZ assistant 8770: down -> starting TZ-assistant.bat'
  Start-BatchHidden (Join-Path $root 'TZ-assistant.bat') '' 'tz-assistant'
  if (Wait-Port 8770 30) { Log 'TZ assistant 8770: started' } else { Log 'TZ assistant 8770: did not start in 30s' }
}
# The tz-control2 tunnel now points to the experimental server on 8770; the live demo
# on 8766 remains its data/API backend and is kept up by the block above.
if ((Test-Listen 8770) -and -not (Has-Process '*config-tz-control2*') -and -not (Has-Process '*tunnel.mjs*run tz-control2*')) {
  Log 'tunnel tz-control2: down -> starting'
  Start-NodeHidden (Join-Path $root 'tunnel.mjs') 'run tz-control2' 'tunnel-tz'
}

if (-not (Test-Listen 8767)) {
  if (-not (Test-Listen 3081)) {
    Log 'TZ bot 8767: skipped - NW site 3081 is not listening yet'
  } else {
    if ($nwStarted) { Start-Sleep -Seconds 3 }
    # TZ-bot.bat kills stale bot workers first, then starts a clean bot and its demo server.
    Log 'TZ bot 8767: down -> starting TZ-bot.bat'
    Start-BatchHidden (Join-Path $root 'TZ-bot.bat') '' 'tz-bot'
    if (Wait-Port 8767 30) { Log 'TZ bot 8767: started' } else { Log 'TZ bot 8767: did not start in 30s' }
  }
}
