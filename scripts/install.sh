#!/usr/bin/env bash
# VIP one-time setup (T-CM6 S1.1; brief docs/build/T-CM6-demo-integration.md §3.1). Run via `npm run setup`.
# Idempotent: every step checks first and prints what it does. Never prints secrets.
#   SKIP_LIVEKIT=1  skip the livekit-server install (CI, text-mode-only machines)
#   SKIP_MODELS=1   skip the turn-detector / VAD model download (offline)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Print a step header.
step() { printf '\n==> %s\n' "$*"; }
# Print a warning (stderr).
warn() { printf 'WARN: %s\n' "$*" >&2; }

step "1/5 Node and npm"
command -v node >/dev/null || { echo "Node is missing: install Node >= 22 (https://nodejs.org)" >&2; exit 1; }
command -v npm >/dev/null || { echo "npm is missing" >&2; exit 1; }
NODE_VERSION="$(node -p 'process.versions.node')"
NODE_MAJOR="${NODE_VERSION%%.*}"
NODE_MINOR="$(echo "$NODE_VERSION" | cut -d. -f2)"
echo "node $NODE_VERSION, npm $(npm -v)"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Node >= 22 required (package.json engines), found $NODE_VERSION" >&2
  exit 1
elif [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 13 ]; then
  warn "Node < 22.13: jsdom 29 (web tests) needs >= 22.13"
fi

step "2/5 livekit-server"
if [ "${SKIP_LIVEKIT:-}" = "1" ]; then
  echo "skipped (SKIP_LIVEKIT=1)"
elif command -v livekit-server >/dev/null; then
  echo "found: $(command -v livekit-server)"
elif [ "$(uname -s)" = "Darwin" ]; then
  command -v brew >/dev/null || { echo "Homebrew is missing: https://brew.sh, then rerun" >&2; exit 1; }
  echo "brew install livekit"
  brew install livekit
else
  # Linux installer from https://docs.livekit.io/home/self-hosting/local/ (unpinned; may ask for sudo)
  echo "curl -sSL https://get.livekit.io | bash"
  curl -sSL https://get.livekit.io | bash
fi
if [ "${SKIP_LIVEKIT:-}" != "1" ]; then
  command -v livekit-server >/dev/null || { echo "livekit-server still not on PATH" >&2; exit 1; }
  livekit-server --version
fi

step "3/5 npm ci (never npm install: README §8)"
npm ci

step "4/5 turn-detector / VAD model files (@livekit/agents 1.11: npx livekit-agents download-files)"
if [ "${SKIP_MODELS:-}" = "1" ]; then
  echo "skipped (SKIP_MODELS=1)"
else
  (cd apps/agent && npx --no-install livekit-agents download-files) ||
    warn "model download failed (offline?); rerun later: cd apps/agent && npx livekit-agents download-files"
fi

step "5/5 .env"
if [ -f .env ]; then
  echo ".env exists, left unchanged"
else
  cp .env.example .env
  echo "created .env from .env.example"
fi
if ! grep -Eq '^OPENAI_API_KEY=.+' .env; then
  echo "OPENAI_API_KEY is empty: fine for text mode with ENGINE=fake / LLM_MODE=replay; voice mode needs it (#16)"
fi

printf '\nSetup done. Next: npm run check; voice: livekit-server --dev (or npm run demo once S1.3 exists).\n'
