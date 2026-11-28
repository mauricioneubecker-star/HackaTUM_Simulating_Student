# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 13:29
- **MESSAGES read up to:** 2026-11-28 13:29

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #4 T-CM5: S1.1 (server skeleton) and S1.3 (picker, chosen look) are on main. Running: server S1.2 + S1.5 on `t-cm5-server`, web S1.4 (text mode → M1) on `t-cm5-web`. Then the S1.4 UI loop against the real server, S1.6 face, voice mode.
2. #15 T-CM11: S1.1 (schema + parser) is on main. Running: S1.2 prompt + S1.3 `createBrain` on `t-cm11-llm-brain`. S1.4 follows once the guard (#1 S1.2c, CM's stream A) exists.
3. Waiting for LM's look sign-off on the S1.3 screenshots (text size, brand mark, sidebar entries) and the decision how pain points reach the student view.

## Blockers / needs from others

- #15 S1.4 (integration) needs #1 S1.2c (brain guard, fallback; CM's stream A since the 13:08 handover). The guard-boundary proposal on #1 is not acked yet; the brain follows it until amended.
- #4 S1.9 (`ENGINE=real`) needs #1 S1.4a (`createEngineFactory().create()` still throws); the server runs the fake engine until then.
- #4 S1.7 / S1.8 (voice mode in the web app) need a running `livekit-server`; it is not installed on this machine yet (the Linux installer may need sudo).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (913 tests, 13:35), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
