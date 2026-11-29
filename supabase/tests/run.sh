#!/usr/bin/env bash
# Spins up a throwaway Postgres 16, applies stubs + migrations once into a template database,
# then runs each *_test.sql file in its own fresh copy.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$(mktemp -d)"; PORT="${PORT:-55432}"
trap '"$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT
"$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA -c listen_addresses=''" -l "$DATA/log" start >/dev/null
PSQL=(psql -X -q -At -h "$DATA" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c "create database tmpl"
"${PSQL[@]}" -d tmpl -f "$HERE/supabase_stubs.sql"
for f in "$HERE"/../migrations/*.sql; do echo "apply $(basename "$f")"; "${PSQL[@]}" -d tmpl -f "$f"; done
n=0
for t in "$HERE"/*_test.sql; do
  n=$((n + 1)); db="t$n"
  echo "== $(basename "$t")"
  "${PSQL[@]}" -d postgres -c "create database $db template tmpl"
  "${PSQL[@]}" -d "$db" -v fixtures="$HERE/fixtures" -f "$t" 2>&1 | grep -E "NOTICE|ERROR|FAIL" | sed -E "s/^.*(NOTICE|ERROR): +//"
  test "${PIPESTATUS[0]}" -eq 0
done
echo "ALL DATABASE TESTS PASSED"
