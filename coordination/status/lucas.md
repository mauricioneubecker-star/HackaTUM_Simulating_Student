# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 12:35
- **MESSAGES read up to:** 2026-11-28 12:35

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #4 T-CM5: plans are posted (server S1.1 / S1.2 / S1.5; web S1.3 / S1.4; three look options for D-CM22 on branch `t-cm5-look-options`). After LM's OK: server stream and web stream in parallel on branch `t-cm5-web` (worktree `.claude/worktrees/t-cm5-web`), server S1.1 first because `npm run demo` needs `apps/server/src/main.ts`.
2. #15 T-CM11: plan for S1.1–S1.3 is posted; guard-boundary proposal for MN is on #1. After LM's OK and MN's ack: schema + parser, prompt, `createBrain` on branch `t-cm11-llm-brain`.

## Blockers / needs from others

- #15 S1.4 (integration) needs #1 S1.2c (brain guard, fallback); MN's ack on the guard boundary (#1) before S1.2.
- #4 S1.9 (`ENGINE=real`) needs #1 S1.4a (`createEngineFactory().create()` still throws); the server runs the fake engine until then.
- #4 S1.7 / S1.8 (voice mode in the web app) need a running `livekit-server`; it is not installed on this machine yet (the Linux installer may need sudo).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (406 tests incl. skipped, 12:30), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
