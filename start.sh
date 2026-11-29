#!/usr/bin/env bash
# start.sh: one command to start a local VIP session and end with a callable website (#195, D-RM4, STARTUP.md).
#
#   ./start.sh                 ask the mode (free / voice / full), then start
#   ./start.sh free            text interview, nothing paid
#   ./start.sh voice --yes     paid: voice + LLM brain (the human said yes for this run)
#   ./start.sh full --open     paid: voice + brain + Anam avatar; open the browser when ready
#   ./start.sh free --dry-run  print what would start; start nothing
#   ./start.sh free --student  student-only run: no tutor view, no Case lab (both are on by default)
#
# Mode source (D-CM100): the argument, else VIP_MODE in the shell, else VIP_MODE in .env, then .env.shared (like npm run
# session), else a prompt. A paid mode always asks "Type yes" unless --yes is given.
# The mode is passed as VIP_MODE to scripts/session.ts, which sets everything else (see STARTUP.md). The script waits
# until the website answers through its API proxy (web + server up; voice / full: the agent registered too), prints
# "VIP_READY <url>" and keeps running until Ctrl+C, which stops every process it started.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

WEB_URL="http://localhost:5173"
WEB_PORT=5173
SERVER_PORT=8787 # the web's /api proxy is fixed to it (apps/web/vite.config.ts)
TIMEOUT=240
MODE="${VIP_MODE:-}"
YES=0
OPEN=0
DRY=0
STUDENT="${VIP_STUDENT:-}"

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  echo "Options: --yes (confirm a paid mode), --open (open the browser), --student (no tutor view / Case lab), --dry-run, --timeout <s> (default $TIMEOUT), -h"
}

while [ $# -gt 0 ]; do
  case "$1" in
    free | voice | full) MODE="$1" ;;
    --yes | -y) YES=1 ;;
    --open) OPEN=1 ;;
    --dry-run) DRY=1 ;;
    --student) STUDENT=1 ;;
    --timeout) TIMEOUT="${2:?--timeout needs seconds}"; shift ;;
    -h | --help) usage; exit 0 ;;
    *) echo "start.sh: unknown argument '$1'" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

say() { printf '[start] %s\n' "$*"; }
fail() { printf '[start] %s\n' "$1" >&2; exit "${2:-1}"; }

# 1. The D-RM4 question: which mode? Ask the human when none was given and no setting names one (D-CM100).
if [ -z "$MODE" ]; then
  for f in .env .env.shared; do # same order as loadEnv: .env over .env.shared
    [ -n "$MODE" ] || MODE="$( (grep -E '^VIP_MODE=' "$f" 2>/dev/null || true) | tail -n 1 | cut -d= -f2- | sed 's/[[:space:]]*#.*//' | tr -d ' "'"'"'' | tr 'A-Z' 'a-z')"
  done
  [ -z "$MODE" ] || say "mode '$MODE' from the settings (.env / .env.shared; pass a mode to override)"
fi
if [ -z "$MODE" ]; then
  if [ ! -t 0 ]; then
    fail "no mode given and no terminal to ask: ask your human (free / voice / full, STARTUP.md) and pass it, e.g. ./start.sh free" 2
  fi
  echo "How do you want to start the session?"
  echo "  1) free   - without any paid additions (text interview)"
  echo "  2) voice  - only the voice and the brain paid (OpenAI)"
  echo "  3) full   - all paid additions (voice, brain and the Anam avatar)"
  read -r -p "Choose 1, 2 or 3 [1]: " pick || fail "no answer: not started" 2
  case "${pick:-1}" in
    1 | free) MODE=free ;;
    2 | voice) MODE=voice ;;
    3 | full) MODE=full ;;
    *) fail "unknown choice '$pick'" 2 ;;
  esac
fi
case "$MODE" in free | voice | full) ;; *) fail "VIP_MODE must be free, voice or full (got '$MODE')" 2 ;; esac

# 2. A paid mode needs an explicit yes for this run (CLAUDE.md §4: no standing approvals).
if [ "$MODE" != free ] && [ "$DRY" = 0 ] && [ "$YES" = 0 ]; then
  if [ ! -t 0 ]; then
    fail "'$MODE' is a paid run: get your human's yes for this run, add the planned BUDGET.md line, then pass --yes" 2
  fi
  echo "'$MODE' is a PAID run (OpenAI$([ "$MODE" = full ] && echo " + Anam minutes")). Planned line in coordination/BUDGET.md first."
  read -r -p "Type yes to start it: " ok || fail "no answer: not started" 1
  [ "$ok" = yes ] || fail "not started" 1
fi

# 3. Basics.
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$node_major" -ge 22 ] || fail "Node >= 22 needed (found: $(node -v 2>/dev/null || echo none))"
[ -d node_modules ] || fail "node_modules missing: run npm ci first (CLAUDE.md §0)"
if [ ! -f .env ]; then
  [ "$MODE" = free ] || fail "no .env: cp .env.example .env and add the keys ('$MODE' needs them)"
  say "no .env: the free mode runs on the defaults"
fi
# Both address families: on macOS Vite listens on [::1] only (localhost resolves to ::1 first).
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null || (exec 3<>"/dev/tcp/::1/$1") 2>/dev/null; }
env_port="${PORT:-}"
# PORT: process env > .env > .env.shared (#210).
for f in .env .env.shared; do
  [ -n "$env_port" ] || env_port="$( (grep -E '^PORT=' "$f" 2>/dev/null || true) | tail -n 1 | cut -d= -f2 | tr -d ' "')"
done
if [ -n "$env_port" ] && [ "$env_port" != "$SERVER_PORT" ]; then
  fail "PORT=$env_port, but the web's /api proxy expects the server on $SERVER_PORT: unset PORT or set it to $SERVER_PORT"
fi
if [ "$DRY" = 0 ]; then
  for p in "$WEB_PORT" "$SERVER_PORT"; do
    port_busy "$p" && fail "port $p is in use: a session is probably running already (stop it first, or open $WEB_URL)"
  done
fi

if [ "$DRY" = 1 ]; then
  VIP_MODE="$MODE" VIP_STUDENT="$STUDENT" node_modules/.bin/tsx scripts/session.ts --dry-run --yes
  exit $?
fi

# 4. Start the session in its own process group, log to a file and show the log live.
LOG_DIR="${TMPDIR:-/tmp}/vip-session"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/session-$(date +%Y%m%d-%H%M%S)-$MODE.log"
: >"$LOG"
# A watchdog in the session's process group stops the session when this script is gone for any reason (also a
# SIGKILL, which no trap sees), so no server / agent is left behind. It signals the whole group like Ctrl+C does:
# session.ts only forwards a signal to its npx child, which does not pass it on to concurrently.
# The live log view (tail) runs in that group too, writing to this script's stdout (fd 3), so it never outlives it.
exec 3>&1
set -m
VIP_MODE="$MODE" VIP_STUDENT="$STUDENT" START_PID=$$ LOG="$LOG" bash -c '
  node_modules/.bin/tsx scripts/session.ts --yes & s=$!
  tail -n +1 -f "$LOG" >&3 &
  trap "" INT # Ctrl+C reaches the session and tail directly; the watchdog stays to the end
  alive() { kill -0 "$START_PID" 2>/dev/null && ! ps -o stat= -p "$START_PID" 2>/dev/null | grep -q Z; }
  while alive && kill -0 "$s" 2>/dev/null; do sleep 2; done
  if kill -0 "$s" 2>/dev/null; then
    trap "" INT TERM
    kill -INT 0
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$s" 2>/dev/null || break; sleep 1; done
    kill -TERM 0
  fi
  wait "$s"' >"$LOG" 2>&1 &
SESSION_PID=$!
set +m
exec 3>&-

stop() {
  trap - INT TERM HUP EXIT
  if kill -0 -- "-$SESSION_PID" 2>/dev/null; then
    say "stopping the session …"
    kill -INT -- "-$SESSION_PID" 2>/dev/null || true
    # Wait on the whole group (the agent deregisters, the avatar closes), then TERM what is left.
    for _ in $(seq 1 20); do kill -0 -- "-$SESSION_PID" 2>/dev/null || break; sleep 0.5; done
    kill -TERM -- "-$SESSION_PID" 2>/dev/null || true
  fi
  say "stopped (log: $LOG)"
  if [ "$MODE" != free ]; then
    say "paid run: npm run usage -- --collect --who <XX> --issue \"#n\" --append, then the actuals line in BUDGET.md"
  fi
}
trap 'stop; exit 130' INT TERM HUP
trap stop EXIT

# 5. Wait until the website answers (the web's /api proxy reaches the server) and, with voice, the agent registered.
# The server port first, so the web proxy logs no "connection refused" while the server is still starting.
healthy() {
  port_busy "$SERVER_PORT" &&
    node -e "fetch('$WEB_URL/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null
}
agent_ready() { [ "$MODE" = free ] || grep -q "registered worker" "$LOG"; }
deadline=$((SECONDS + TIMEOUT))
until healthy && agent_ready; do
  if ! kill -0 "$SESSION_PID" 2>/dev/null; then
    say "the session stopped before the website was up; last lines of $LOG:" >&2
    tail -n 25 "$LOG" >&2
    exit 1
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    say "not ready after ${TIMEOUT}s (web/server $(healthy && echo up || echo down), agent $(agent_ready && echo up || echo down)); last lines of $LOG:" >&2
    tail -n 25 "$LOG" >&2
    exit 1
  fi
  sleep 1
done

echo
say "────────────────────────────────────────────────"
say "VIP_READY $WEB_URL  (mode: $MODE$([ -n "$STUDENT" ] && [ "$STUDENT" != 0 ] && echo ", student only" || echo ", tutor view + Case lab on"))"
say "log: $LOG · stop: Ctrl+C"
say "────────────────────────────────────────────────"
if [ "$OPEN" = 1 ]; then
  if command -v xdg-open >/dev/null; then xdg-open "$WEB_URL" >/dev/null 2>&1 || true
  elif command -v open >/dev/null; then open "$WEB_URL" || true
  fi
fi

set +e
wait "$SESSION_PID"
code=$?
set -e
exit "$code"
