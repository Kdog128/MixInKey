#!/usr/bin/env bash
# Build, start, capture, stop — all in the foreground.
#
#   qa/run-capture.sh --phase=phase-0 [--pairs] [--no-build] [--skip-capture]
#                     [--base-dir=/home/murmur/wt-phase0-before] [--base-ref=main] [--base-mock]
#                     [--strict] [--viewport=desktop|mobile|both] [--no-screenshots] [--only=scene-id,…]
#
# 1. Head = this checkout: `pnpm build`, then `next start` on :3100 (HEAD_PORT) with
#    MOCK_APIS=1, MOCK_NOW=<the harness clock>, MOCK_SEED (default demo) and
#    RATE_LIMIT_SCALE (default 20: one IP walks the whole app; see lib/rate-limit.ts).
#    MOCK_FAIL / MOCK_LATENCY / MOCK_LOG pass through from your environment.
# 2. With --pairs, base = the git worktree at --base-dir (created from --base-ref
#    if missing; deps installed if missing), built and started on :3200
#    (BASE_PORT) with no API keys and no mock mode — today's keyless experience.
#    --base-mock runs the base in mock mode too (same env as head), for phases
#    whose change isn't mock mode itself.
# 3. Runs qa/capture.mjs against head, then (with --pairs) qa/pairs.mjs base vs head.
# 4. Always stops both servers (whole process group) and restores
#    next-env.d.ts / tsconfig.tsbuildinfo churn in both trees.
#
# Both servers run with every provider/Supabase key unset, and the script
# refuses to run if a tree has a .env* file (Next.js would load it). Server and
# build output go to qa/console/<phase>-server-head.log / -server-base.log
# (committed; secret values from the caller's environment are redacted, and logs over
# 400 lines are trimmed to the build/startup, error and warning lines, and the end).
# A `next dev` on the same tree is fine; another build/start there is refused.
# Exit status: the capture's, else the pairs'.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PHASE=phase-0
PAIRS=0
BUILD=1
CAPTURE=1
BASE_DIR=/home/murmur/wt-phase0-before
BASE_REF=main
BASE_MOCK=0
HEAD_PORT="${HEAD_PORT:-3100}"
BASE_PORT="${BASE_PORT:-3200}"
CAPTURE_ARGS=()
PAIRS_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --phase=*) PHASE="${arg#*=}" ;;
    --pairs) PAIRS=1 ;;
    --no-build) BUILD=0 ;;
    --skip-capture) CAPTURE=0 ;;
    --base-dir=*) BASE_DIR="${arg#*=}" ;;
    --base-ref=*) BASE_REF="${arg#*=}" ;;
    --base-mock) BASE_MOCK=1 ;;
    --strict | --viewport=* | --no-screenshots) CAPTURE_ARGS+=("$arg") ;;
    --only=*) PAIRS_ARGS+=("$arg") ;;
    -h | --help) sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "run-capture: unknown argument $arg" >&2; exit 2 ;;
  esac
done

die() { echo "run-capture: $*" >&2; exit 1; }
say() { echo "[run-capture] $*"; }

cd "$REPO"
CLOCK="$(node --input-type=module -e 'import { CLOCK } from "./qa/harness.mjs"; console.log(CLOCK)')"
LOG_DIR="$REPO/qa/console"
HEAD_LOG="$LOG_DIR/$PHASE-server-head.log"
BASE_LOG="$LOG_DIR/$PHASE-server-base.log"
mkdir -p "$LOG_DIR"

# ── Keyless environment ──────────────────────────────────────────────────────
SECRETS=()
for name in $(compgen -e); do
  case "$name" in
    SPOTIFY_* | SUPABASE_* | NEXT_PUBLIC_SUPABASE_* | RAPIDAPI_* | GETSONGBPM_* | LASTFM_* | PERPLEXITY_* | \
    MUSICBRAINZ_* | ORPHAN_SETLISTS_* | MOCK_APIS | MOCK_DB_FILE | MOCK_NOW)
      value="${!name}"
      [ "${#value}" -ge 8 ] && SECRETS+=("$value")
      unset "$name" ;;
  esac
done

TREES=("$REPO")
if [ "$PAIRS" = 1 ]; then
  if [ ! -d "$BASE_DIR" ]; then
    say "creating base worktree $BASE_DIR from $BASE_REF"
    git -C "$REPO" worktree add "$BASE_DIR" "$BASE_REF"
  fi
  TREES+=("$BASE_DIR")
fi

for tree in "${TREES[@]}"; do
  for f in "$tree"/.env*; do
    [ -e "$f" ] && [[ "$f" != *.example ]] && die "$f exists — Next.js would load it. Move it aside for keyless captures."
  done
  # Another production build/server here would share .next/. A dev server is fine:
  # Next 16 keeps dev output in .next/dev, which `next build` preserves.
  for pid in $(pgrep '^next-server' || true) $(pgrep -f '^node .*next/dist/bin/next build' || true); do
    [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$tree" ] || continue
    tr '\0' ' ' <"/proc/$(ps -o ppid= -p "$pid" | tr -d ' ')/cmdline" 2>/dev/null | grep -q 'next dev' && continue
    die "a Next.js build/server (pid $pid) is running in $tree — stop it first."
  done
done
for port in "$HEAD_PORT" $([ "$PAIRS" = 1 ] && echo "$BASE_PORT"); do
  (echo >"/dev/tcp/127.0.0.1/$port") 2>/dev/null && die "port $port is already in use."
done

# ── Cleanup (always) ─────────────────────────────────────────────────────────
PIDS=()
cleanup() {
  local status=$?
  for pid in "${PIDS[@]}"; do kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; done
  for _ in $(seq 1 20); do
    local alive=0
    for pid in "${PIDS[@]}"; do kill -0 "$pid" 2>/dev/null && alive=1; done
    [ "$alive" = 0 ] && break
    sleep 0.5
  done
  for pid in "${PIDS[@]}"; do kill -KILL -- "-$pid" 2>/dev/null || true; done
  for tree in "${TREES[@]}"; do
    for f in next-env.d.ts tsconfig.tsbuildinfo; do
      git -C "$tree" ls-files --error-unmatch "$f" >/dev/null 2>&1 && ! git -C "$tree" diff --quiet -- "$f" \
        && git -C "$tree" checkout -q -- "$f"
    done
  done
  for log in "$HEAD_LOG" "$BASE_LOG"; do
    [ -f "$log" ] && [ "${#SECRETS[@]}" -gt 0 ] && printf '%s\n' "${SECRETS[@]}" | node -e '
      const fs = require("fs");
      const secrets = fs.readFileSync(0, "utf8").split("\n").filter(Boolean);
      const file = process.argv[1];
      let text = fs.readFileSync(file, "utf8");
      for (const s of secrets) text = text.split(s).join("[redacted]");
      fs.writeFileSync(file, text);' "$log"
    # The app logs every cache row in mock mode (~5000 lines a run): keep the build and
    # startup, every error/warning line and the end, so the committed log stays small.
    [ -f "$log" ] && node -e '
      const fs = require("fs");
      const file = process.argv[1];
      const lines = fs.readFileSync(file, "utf8").split("\n");
      if (lines.length <= 400) process.exit(0);
      const head = lines.slice(0, 120), tail = lines.slice(-60), middle = lines.slice(120, -60);
      const flagged = middle.filter((l) => /error|warn|fail|⨯|unhandled|exception/i.test(l)).slice(0, 150);
      const note = `… ${middle.length - flagged.length} routine lines trimmed by qa/run-capture.sh; ${flagged.length} error/warning lines kept …`;
      fs.writeFileSync(file, [...head, note, ...flagged, "…", ...tail].join("\n"));' "$log"
  done
  [ "${#PIDS[@]}" -gt 0 ] && say "servers stopped"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# ── Build + start ────────────────────────────────────────────────────────────
build() { # tree log [env…]
  local tree=$1 log=$2; shift 2
  if [ "$BUILD" = 0 ] && [ -f "$tree/.next/BUILD_ID" ]; then return; fi
  say "building $tree"
  echo "=== pnpm build ($(git -C "$tree" log -1 --format='%h %s')) ===" >>"$log"
  (cd "$tree" && env "$@" pnpm build) >>"$log" 2>&1 || die "build failed in $tree — see ${log#"$REPO"/}"
}

start() { # tree port log [env…]
  local tree=$1 port=$2 log=$3; shift 3
  echo "=== next start :$port ===" >>"$log"
  (cd "$tree" && exec setsid env "$@" ./node_modules/.bin/next start -p "$port" -H 127.0.0.1) >>"$log" 2>&1 &
  local pid=$!
  PIDS+=("$pid")
  for _ in $(seq 1 120); do
    kill -0 "$pid" 2>/dev/null || { tail -20 "$log" >&2; die "server in $tree exited — see ${log#"$REPO"/}"; }
    curl -sf -o /dev/null --max-time 5 "http://127.0.0.1:$port/" && { say "ready: http://127.0.0.1:$port ($tree)"; return; }
    sleep 0.5
  done
  die "server in $tree not ready after 60s — see ${log#"$REPO"/}"
}

HEAD_ENV=(MOCK_APIS=1 "MOCK_NOW=$CLOCK" "MOCK_SEED=${MOCK_SEED:-demo}" "RATE_LIMIT_SCALE=${RATE_LIMIT_SCALE:-20}")
: >"$HEAD_LOG"
build "$REPO" "$HEAD_LOG" "${HEAD_ENV[@]}"
start "$REPO" "$HEAD_PORT" "$HEAD_LOG" "${HEAD_ENV[@]}"

if [ "$PAIRS" = 1 ]; then
  : >"$BASE_LOG"
  [ -d "$BASE_DIR/node_modules" ] || (cd "$BASE_DIR" && pnpm install --frozen-lockfile) >>"$BASE_LOG" 2>&1
  BASE_ENV=()
  [ "$BASE_MOCK" = 1 ] && BASE_ENV=("${HEAD_ENV[@]}")
  build "$BASE_DIR" "$BASE_LOG" "${BASE_ENV[@]}"
  start "$BASE_DIR" "$BASE_PORT" "$BASE_LOG" "${BASE_ENV[@]}"
fi

# ── Capture ──────────────────────────────────────────────────────────────────
status=0
if [ "$CAPTURE" = 1 ]; then
  node qa/capture.mjs "--phase=$PHASE" "--base-url=http://127.0.0.1:$HEAD_PORT" "${CAPTURE_ARGS[@]}" || status=$?
fi
if [ "$PAIRS" = 1 ]; then
  pairs_status=0
  node qa/pairs.mjs "--phase=$PHASE" "--base=http://127.0.0.1:$BASE_PORT" "--head=http://127.0.0.1:$HEAD_PORT" "${PAIRS_ARGS[@]}" \
    || pairs_status=$?
  [ "$status" = 0 ] && status=$pairs_status
fi
exit "$status"
