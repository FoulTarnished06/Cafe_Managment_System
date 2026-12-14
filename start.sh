#!/usr/bin/env bash
# Dopamine: start it, on macOS or Linux. Run ./setup.sh once first. Then open http://localhost:8000.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
port="${PORT:-8000}"

[ -x "$root/backend/.venv/bin/python" ] && [ -f "$root/frontend/dist/index.html" ] || { echo 'Run ./setup.sh first.' >&2; exit 1; }

started=0
if grep -q postgresql "$root/backend/.env" 2>/dev/null && [ -f "$root/.pgdata/PG_VERSION" ]; then
  if ! pg_ctl -D "$root/.pgdata" status >/dev/null 2>&1; then
    pg_ctl -D "$root/.pgdata" -o "-p 5433 -k /tmp" -l "$root/.pgdata.log" -w start >/dev/null
    started=1
  fi
fi
stop() { [ "$started" = 1 ] && pg_ctl -D "$root/.pgdata" -w stop >/dev/null && echo 'PostgreSQL stopped.'; }
trap stop EXIT

printf '\nDopamine is running at http://localhost:%s\n' "$port"
echo 'Demo cafes: /c/kettle-theory, /c/marble-table, /c/night-shift'
echo 'Demo owner logins: owner@kettletheory.example, owner@marbletable.example, owner@nightshift.example (password dopamine123)'
cd "$root/backend"
.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port "$port"
