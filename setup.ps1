# Dopamine: install everything it needs, on Windows.
# Run once from the project folder:
#   powershell -ExecutionPolicy Bypass -File setup.ps1
# Add -SQLite to skip PostgreSQL and use a single-file database instead.

param([switch]$SQLite)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = $PSScriptRoot
$pgVersion = '16.6-1'
$pgPort = 5433

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }

Step 'Checking Python and Node.js'
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Fail 'Python is not installed. Install Python 3.11 or later from https://www.python.org/downloads/ and tick "Add python.exe to PATH".' }
$py = (& python -c "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}')")
if ([version]$py -lt [version]'3.11') { Fail "Python $py found, but 3.11 or later is needed." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'Node.js is not installed. Install Node.js 20 or later from https://nodejs.org/' }
$nodeMajor = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 20) { Fail "Node.js $(& node --version) found, but version 20 or later is needed." }
Write-Host "Python $py, Node.js $(& node --version)"

Step 'Installing the backend (backend\.venv)'
Set-Location "$root\backend"
if (-not (Test-Path '.venv')) { python -m venv .venv }
$venvPython = "$root\backend\.venv\Scripts\python.exe"
& $venvPython -m pip install --upgrade pip --quiet
& $venvPython -m pip install -r requirements.txt --quiet
if ($LASTEXITCODE -ne 0) { Fail 'Installing the backend packages failed. Read the error above.' }

$databaseUrl = ''
if (-not $SQLite) {
  Step 'Setting up PostgreSQL in .tools\pgsql (downloads about 300 MB once, no admin rights needed)'
  $pgDir = "$root\.tools\pgsql"
  $dataDir = "$root\.pgdata"
  try {
    if (-not (Test-Path "$pgDir\bin\pg_ctl.exe")) {
      New-Item -ItemType Directory -Force "$root\.tools" | Out-Null
      $zip = "$root\.tools\postgresql.zip"
      if (-not (Test-Path $zip)) {
        Invoke-WebRequest "https://get.enterprisedb.com/postgresql/postgresql-$pgVersion-windows-x64-binaries.zip" -OutFile $zip
      }
      tar -xf $zip -C "$root\.tools" pgsql/bin pgsql/lib pgsql/share
      if ($LASTEXITCODE -ne 0) { throw 'Unpacking PostgreSQL failed.' }
      Remove-Item $zip
    }
    if (-not (Test-Path "$dataDir\PG_VERSION")) {
      & "$pgDir\bin\initdb.exe" -D $dataDir -U postgres -A trust -E UTF8 --no-locale | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Creating the database folder failed.' }
    }
    # Started in its own hidden window: a server started from this console would keep
    # the console's output open and the script would never move on.
    $pg = Start-Process "$pgDir\bin\pg_ctl.exe" -ArgumentList @('-D', "`"$dataDir`"", '-o', "`"-p $pgPort`"", '-l', "`"$root\.pgdata.log`"", '-w', 'start') -WindowStyle Hidden -PassThru
    $pg.WaitForExit()
    if ($pg.ExitCode -ne 0) { throw 'Starting PostgreSQL failed.' }
    & "$pgDir\bin\psql.exe" -h 127.0.0.1 -p $pgPort -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='dopamine'" | Set-Variable exists
    if (-not $exists) { & "$pgDir\bin\createdb.exe" -h 127.0.0.1 -p $pgPort -U postgres dopamine }
    $databaseUrl = "postgresql+psycopg://postgres@127.0.0.1:$pgPort/dopamine"
    Write-Host "PostgreSQL is ready on port $pgPort."
  } catch {
    Write-Host "PostgreSQL could not be set up ($($_.Exception.Message)). Using SQLite instead; everything still works." -ForegroundColor Yellow
  }
}
if (-not $databaseUrl) { $databaseUrl = "sqlite:///$($root -replace '\\','/')/backend/dopamine.db" }
Set-Content -Path "$root\backend\.env" -Value "DATABASE_URL=$databaseUrl" -Encoding ascii

Step 'Adding the demo cafes and their sales history'
$env:DATABASE_URL = $databaseUrl
& $venvPython -m app.seed
if ($LASTEXITCODE -ne 0) { Fail 'Adding the demo data failed. Read the error above.' }
if (Test-Path "$root\.tools\pgsql\bin\pg_ctl.exe") { & "$root\.tools\pgsql\bin\pg_ctl.exe" -D "$root\.pgdata" -w stop | Out-Null }

Step 'Installing and building the frontend'
Set-Location "$root\frontend"
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'Installing the frontend packages failed. Read the error above.' }
npm run build
if ($LASTEXITCODE -ne 0) { Fail 'Building the frontend failed. Read the error above.' }

Set-Location $root
Write-Host "`nSetup complete. Start Dopamine with:" -ForegroundColor Green
Write-Host '  powershell -ExecutionPolicy Bypass -File start.ps1'
