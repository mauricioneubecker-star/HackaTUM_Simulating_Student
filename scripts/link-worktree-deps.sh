#!/usr/bin/env bash
# Give a git worktree the main checkout's node_modules via symlinks instead of a fresh `npm ci` (~0.9 GB each).
# Parallel agent worktrees filled the disk on 2026-11-28 (T-CM6). Run from inside the worktree:
#   bash scripts/link-worktree-deps.sh [<main checkout>]   (default: the first entry of `git worktree list`)
# @vip/* stay relative symlinks, so they point at THIS worktree's packages/ and apps/ (your edits are seen);
# third-party packages and .bin resolve into the main checkout. Don't run `npm ci` / `npm install` in a linked
# worktree (it would write through the links into the main checkout); after a lockfile change, run `npm ci` in the
# main checkout. Idempotent: replaces an existing node_modules link tree, refuses a real installed node_modules.
set -euo pipefail

WT="$(git rev-parse --show-toplevel)"
MAIN="${1:-$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')}"
[ "$WT" != "$MAIN" ] || { echo "run this inside a worktree, not the main checkout" >&2; exit 1; }
[ -d "$MAIN/node_modules" ] || { echo "no node_modules in $MAIN: run npm ci there first" >&2; exit 1; }

# Link one node_modules directory: every entry symlinked to the main one, @vip copied as relative links.
link_dir() {
  local src="$1" dst="$2"
  if [ -e "$dst" ] && [ ! -f "$dst/.linked-worktree-deps" ]; then
    echo "$dst exists and is a real install; remove it first" >&2
    exit 1
  fi
  rm -rf "$dst"
  mkdir -p "$dst"
  touch "$dst/.linked-worktree-deps"
  local entry name
  for entry in "$src"/* "$src"/.bin; do
    [ -e "$entry" ] || continue
    name="$(basename "$entry")"
    if [ "$name" = "@vip" ]; then
      cp -RP "$entry" "$dst/@vip" # relative links → this worktree's workspaces
    else
      ln -s "$entry" "$dst/$name"
    fi
  done
}

link_dir "$MAIN/node_modules" "$WT/node_modules"
for nested in "$MAIN"/packages/*/node_modules "$MAIN"/apps/*/node_modules; do
  [ -d "$nested" ] || continue
  rel="${nested#"$MAIN"/}"
  link_dir "$nested" "$WT/$rel"
done
echo "linked node_modules of $WT -> $MAIN (no npm ci needed)"
