#!/usr/bin/env bash
# Dopamine: install everything it needs, on macOS or Linux.
# Run once from the project folder:   ./setup.sh
# It uses PostgreSQL if initdb and pg_ctl are installed (brew install postgresql@16, or apt install postgresql),
# and SQLite otherwise. Pass --sqlite to always use SQLite.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
port=5433

step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\n%s\n' "$1" >&2; exit 1; }

step 'Checking Python and Node.js'
command -v python3 >/dev/null || fail 'Python 3.11 or later is needed: https://www.python.org/downloads/'
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' || fail 'Python 3.11 or later is needed.'
command -v node >/dev/null || fail 'Node.js 20 or later is needed: https://nodejs.org/'
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || fail 'Node.js 20 or later is needed.'

step 'Installing the backend (backend/.venv)'
cd "$root/backend"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip --quiet
.venv/bin/python -m pip install -r requirements.txt --quiet

url=""
if [ "${1:-}" != "--sqlite" ] && command -v initdb >/dev/null && command -v pg_ctl >/dev/null; then
  step 'Setting up PostgreSQL in .pgdata'
  if [ ! -f "$root/.pgdata/PG_VERSION" ]; then initdb -D "$root/.pgdata" -U postgres -A trust -E UTF8 --no-locale >/dev/null; fi
  pg_ctl -D "$root/.pgdata" -o "-p $port -k /tmp" -l "$root/.pgdata.log" -w start >/dev/null
  psql -h 127.0.0.1 -p $port -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='dopamine'" | grep -q 1 \
    || createdb -h 127.0.0.1 -p $port -U postgres dopamine
  url="postgresql+psycopg://postgres@127.0.0.1:$port/dopamine"
else
  echo 'Using SQLite.'
  url="sqlite:///$root/backend/dopamine.db"
fi
echo "DATABASE_URL=$url" > "$root/backend/.env"

step 'Adding the demo cafes and their sales history'
DATABASE_URL="$url" .venv/bin/python -m app.seed
[ -f "$root/.pgdata/PG_VERSION" ] && pg_ctl -D "$root/.pgdata" -w stop >/dev/null || true

step 'Installing and building the frontend'
cd "$root/frontend"
npm install --no-audit --no-fund
npm run build

printf '\nSetup complete. Start Dopamine with:  ./start.sh\n'
