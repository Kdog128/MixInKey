#!/usr/bin/env bash
# Tests supabase/migrations/ on a throwaway local Postgres (no Docker).
#
#   pnpm test:db            (= bash qa/db/test-migrations.sh)
#   KEEP_PGDATA=1 pnpm test:db   leave the cluster on disk for debugging
#
# Release check (qa/RELEASE_PLAN.md) — same run with overrides:
#   MIGRATIONS_DIR=<dir>     apply <dir>/*.sql instead of supabase/migrations/
#   BASELINE_SQL=<file>      the pre-existing schema; default qa/db/baseline-inferred.sql.
#                            Point it at a real `supabase db dump --schema public`
#                            of production to check against the live schema.
#   EXTRA_ASSERTIONS="a.sql b.sql"  more assertion files, applied after assertions.sql
#
# 1. initdb a fresh cluster under /home/murmur/pgdata-phase1-<random>
#    (PG_BIN, default /usr/lib/postgresql/15/bin), listening only on a unix
#    socket inside that directory.
# 2. Applies, as `postgres`: qa/db/bootstrap.sql (Supabase-like roles, grants,
#    auth.uid() stub) → qa/db/baseline-inferred.sql (the pre-existing tables)
#    → qa/db/snapshot.sql (schema snapshot + test helpers) → every
#    supabase/migrations/*.sql in name order, **twice** (production is
#    migrated by hand, so every file must be safe to run again; the second
#    pass fails on any `create` without `if not exists`/`or replace`, any
#    unguarded `create policy`, or anything else that isn't re-runnable)
#    → qa/db/assertions.sql, then each qa/db/assertions-*.sql (one per later
#    feature) in name order.
# 3. Prints every assertion as PASS/FAIL with a total. Exit 1 if any failed or
#    a file didn't apply.
# 4. Always stops the server and deletes the cluster (trap), unless KEEP_PGDATA=1.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/15/bin}"
PGROOT_BASE="${PGROOT_BASE:-/home/murmur}"
DB_DIR="$REPO/qa/db"

[ -x "$PG_BIN/initdb" ] || { echo "test-db: no initdb in $PG_BIN (set PG_BIN)" >&2; exit 2; }
command -v psql >/dev/null || PATH="$PG_BIN:$PATH"

ROOT="$(mktemp -d "$PGROOT_BASE/pgdata-phase1-XXXXXX")"
DATA="$ROOT/data"
SOCK="$ROOT/sock"
LOG="$ROOT/server.log"
mkdir -p "$SOCK"
PORT=$((20000 + RANDOM % 20000))

cleanup() {
  local status=$?
  "$PG_BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true
  if [ "${KEEP_PGDATA:-0}" = 1 ]; then
    echo "test-db: kept $ROOT (socket $SOCK, port $PORT)"
  else
    rm -rf "$ROOT"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

"$PG_BIN/initdb" -D "$DATA" -U postgres --auth=trust --no-sync -E UTF8 --locale=C.UTF-8 >"$ROOT/initdb.log" 2>&1 \
  || { cat "$ROOT/initdb.log" >&2; exit 1; }
"$PG_BIN/pg_ctl" -D "$DATA" -l "$LOG" -w -t 30 \
  -o "-c listen_addresses='' -k $SOCK -p $PORT -c fsync=off -c full_page_writes=off" start >/dev/null \
  || { cat "$LOG" >&2; exit 1; }

PSQL=(psql -X -q -h "$SOCK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1)

apply() { # file
  local file=$1
  if ! "${PSQL[@]}" -o /dev/null -f "$file" 2>"$ROOT/apply.err"; then
    echo "test-db: FAILED to apply ${file#"$REPO"/}" >&2
    cat "$ROOT/apply.err" >&2
    return 1
  fi
  grep -v 'NOTICE:' "$ROOT/apply.err" >&2 || true
}

apply "$DB_DIR/bootstrap.sql"
apply "${BASELINE_SQL:-$DB_DIR/baseline-inferred.sql}"
apply "$DB_DIR/snapshot.sql"

shopt -s nullglob
migrations=("${MIGRATIONS_DIR:-$REPO/supabase/migrations}"/*.sql)
[ "${#migrations[@]}" -gt 0 ] || { echo "test-db: no migrations found" >&2; exit 1; }
echo "Applying ${#migrations[@]} migration(s) in order:"
for file in "${migrations[@]}"; do
  apply "$file"
  echo "  ok  ${file#"$REPO"/}"
done
echo "Applying them all again (each must be safe to run twice):"
for file in "${migrations[@]}"; do
  apply "$file"
  echo "  ok  ${file#"$REPO"/} (again)"
done

assert_status=0
for file in "$DB_DIR"/assertions.sql "$DB_DIR"/assertions-*.sql ${EXTRA_ASSERTIONS:-}; do
  [ -f "$file" ] || continue
  apply "$file" || { assert_status=$?; break; }
done

# ─── Concurrent claims (Phase 7b): two sessions at the same moment ──────────
# A holder session claims inside an open transaction and keeps it open for a
# second; once its advisory locks are granted, a contender session makes a
# conflicting claim. The contender must wait for the holder's commit and then
# see its result: two accounts on one visitor id → 'taken'; one account's two
# devices claiming first at once → 'needs_merge'; two tabs merging the same
# device → 'already' with the rows moved exactly once.
race() { # holder statement, contender query → "<contender output>|<ms the contender took>"
  "${PSQL[@]}" -At -c "begin; set local role service_role; $1; select pg_sleep(1); commit;" >"$ROOT/holder.out" 2>&1 &
  local holder=$! tries=0
  until [ "$("${PSQL[@]}" -At -c "select count(*) from pg_locks where locktype = 'advisory' and granted")" -ge 2 ]; do
    tries=$((tries + 1)); [ "$tries" -lt 100 ] || break; sleep 0.05
  done
  local start end out
  start=$(date +%s%N)
  out=$("${PSQL[@]}" -At -c "set role service_role; $2" 2>&1)
  end=$(date +%s%N)
  wait "$holder" || true
  echo "${out//$'\n'/ }|$(((end - start) / 1000000))"
}
record() { # name, ok (SQL boolean), detail
  "${PSQL[@]}" -o /dev/null -c "select qa.ok('${1//\'/\'\'}', $2, '${3//\'/}')"
}
if [ "$assert_status" = 0 ]; then
  "${PSQL[@]}" -o /dev/null -c "
    insert into auth.users (id, email) values
      ('bbbbbbbb-0000-4000-8000-000000000001', 'r1@example.com'),
      ('bbbbbbbb-0000-4000-8000-000000000002', 'r2@example.com'),
      ('bbbbbbbb-0000-4000-8000-000000000003', 'r3@example.com');
    insert into public.gigs (client_id, name) values
      ('66666666-6666-4666-8666-666666666666', 'F gig'), ('77777777-7777-4777-8777-777777777777', 'G gig'),
      ('88888888-8888-4888-8888-888888888888', 'H gig'), ('99999999-9999-4999-8999-999999999999', 'J gig');"

  IFS='|' read -r status ms < <(race \
    "select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666')" \
    "select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000002', '66666666-6666-4666-8666-666666666666') ->> 'status'")
  record "concurrency: two accounts claiming one visitor id at once — the second waits, then gets taken" \
    "'$status' = 'taken' and $ms >= 500" "$status after $ms ms"
  record "concurrency: … and exactly one account holds it" \
    "(select count(*) from public.client_claims where client_id = '66666666-6666-4666-8666-666666666666') = 1 and (select user_id from public.account_links where client_id = '66666666-6666-4666-8666-666666666666') = 'bbbbbbbb-0000-4000-8000-000000000001'" ""

  IFS='|' read -r status ms < <(race \
    "select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000003', '77777777-7777-4777-8777-777777777777')" \
    "select r ->> 'status' || ' ' || coalesce(r ->> 'canonical_client_id', '') from (select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000003', '88888888-8888-4888-8888-888888888888') r) x")
  record "concurrency: one account's two devices claiming first at once — one canonical id, the other device is asked to merge" \
    "'$status' = 'needs_merge 77777777-7777-4777-8777-777777777777' and $ms >= 500 and (select count(*) from public.account_links where user_id = 'bbbbbbbb-0000-4000-8000-000000000003') = 1" "$status after $ms ms"

  IFS='|' read -r status ms < <(race \
    "select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999', 'merge')" \
    "select r ->> 'status' || ' ' || coalesce(r #>> '{moved,gigs}', '') from (select public.claim_client_data('bbbbbbbb-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999', 'merge') r) x")
  record "concurrency: two tabs merging the same device at once — the second is a no-op with the same result" \
    "'$status' = 'already 1' and $ms >= 500" "$status after $ms ms"
  record "concurrency: … and the device's rows moved exactly once" \
    "(select count(*) from public.gigs where client_id = '66666666-6666-4666-8666-666666666666') = 2 and (select count(*) from public.gigs where client_id = '99999999-9999-4999-8999-999999999999') = 0 and (select count(*) from public.client_claims where client_id = '99999999-9999-4999-8999-999999999999') = 1" ""
fi

echo
echo "Assertions:"
"${PSQL[@]}" -At -F $'\t' -c \
  "select case when ok then 'PASS' else 'FAIL' end, name, coalesce(detail, '') from qa.results order by seq" |
  while IFS=$'\t' read -r verdict name detail; do
    if [ "$verdict" = PASS ]; then
      printf '  PASS  %s\n' "$name"
    else
      printf '  FAIL  %s — %s\n' "$name" "$detail"
    fi
  done

read -r total failed < <("${PSQL[@]}" -At -F ' ' -c "select count(*), count(*) filter (where not ok) from qa.results")
echo
echo "RLS/migration assertions: $((total - failed)) passed, $failed failed, $total total"
if [ "$assert_status" != 0 ]; then
  echo "test-db: the assertions stopped early (see the error above)" >&2
  exit 1
fi
[ "$failed" = 0 ] || exit 1

# The read-only check the owner runs on production (docs/MIGRATIONS.md) must
# find every object the files create, with RLS on: rows are
# version|kind|name|present|rls_on|settings.
missing=$("${PSQL[@]}" -At -F '|' -f "$DB_DIR/check-schema.sql" | awk -F '|' '$4 != "t" || ($2 == "table" && $5 != "t")')
checked=$("${PSQL[@]}" -At -F '|' -f "$DB_DIR/check-schema.sql" | wc -l)
if [ -n "$missing" ]; then
  echo "check-schema.sql: missing objects or RLS off:" >&2
  echo "$missing" >&2
  exit 1
fi
echo "check-schema.sql: all $checked objects present, RLS on for every table"
