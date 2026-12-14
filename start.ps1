# Dopamine: start it, on Windows. Double-click start.bat, which also installs on the first run, or:
#   powershell -ExecutionPolicy Bypass -File start.ps1
# Then open http://localhost:8000. Press Ctrl+C to stop.
# Options: -Port 8080 to use another port, -NoBrowser to not open the browser.

param([int]$Port = 8000, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$venvPython = "$root\backend\.venv\Scripts\python.exe"
$pgCtl = "$root\.tools\pgsql\bin\pg_ctl.exe"

if (-not (Test-Path $venvPython) -or -not (Test-Path "$root\frontend\dist\index.html")) {
  Write-Host 'Dopamine is not installed yet. Double-click setup.bat, or run: powershell -ExecutionPolicy Bypass -File setup.ps1' -ForegroundColor Red
  exit 1
}

# A second copy can't use the same port; say so plainly instead of failing with an error.
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
  Write-Host "Something is already using port $Port. If it's Dopamine, it's already running: use that window, or close it" -ForegroundColor Yellow
  Write-Host "(press Ctrl+C in it) and start again. To run a second copy, start with -Port 8080." -ForegroundColor Yellow
  exit 1
}

$usesPostgres = (Test-Path "$root\backend\.env") -and ((Get-Content "$root\backend\.env" -Raw) -match 'postgresql')
$startedPostgres = $false
if ($usesPostgres -and (Test-Path $pgCtl)) {
  & $pgCtl -D "$root\.pgdata" status | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Starting PostgreSQL...'
    # Its own hidden window, so the server does not hold this console's output open.
    $pg = Start-Process $pgCtl -ArgumentList @('-D', "`"$root\.pgdata`"", '-o', '"-p 5433"', '-l', "`"$root\.pgdata.log`"", '-w', 'start') -WindowStyle Hidden -PassThru
    $pg.WaitForExit()
    if ($pg.ExitCode -ne 0) { Write-Host 'PostgreSQL did not start. See .pgdata.log.' -ForegroundColor Red; exit 1 }
    $startedPostgres = $true
  }
}

Write-Host "`nDopamine is running at http://localhost:$Port" -ForegroundColor Green
Write-Host 'Demo cafes: /c/kettle-theory, /c/marble-table, /c/night-shift'
Write-Host 'Demo owner logins: owner@kettletheory.example, owner@marbletable.example, owner@nightshift.example (password dopamine123)'
Write-Host "Press Ctrl+C to stop.`n"
if (-not $NoBrowser) { Start-Process "http://localhost:$Port" | Out-Null }

try {
  Set-Location "$root\backend"
  & $venvPython -m uvicorn app.main:app --host 0.0.0.0 --port $Port
} finally {
  if ($startedPostgres) { & $pgCtl -D "$root\.pgdata" -w stop | Out-Null; Write-Host 'PostgreSQL stopped.' }
}
