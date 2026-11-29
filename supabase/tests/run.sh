#!/usr/bin/env bash
# Spins up a throwaway Postgres 16, applies stubs + migrations, runs the RLS tests.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$(mktemp -d)"; PORT="${PORT:-55432}"
trap '"$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT
"$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA -c listen_addresses=''" -l "$DATA/log" start >/dev/null
PSQL=(psql -X -q -At -h "$DATA" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$HERE/supabase_stubs.sql"
for f in "$HERE"/../migrations/*.sql; do echo "apply $(basename "$f")"; "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f "$HERE/rls_test.sql" 2>&1 | grep -E "NOTICE|ERROR|FAIL" | sed -E "s/^.*(NOTICE|ERROR): +//"; test "${PIPESTATUS[0]}" -eq 0
echo "ALL RLS TESTS PASSED"
