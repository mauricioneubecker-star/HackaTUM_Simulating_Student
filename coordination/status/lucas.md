# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 14:30
- **MESSAGES read up to:** 2026-11-28 14:30

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #4 T-CM5: M1 reached. Running: voice-first build per the plan on #4 (V0 shell + brand on `t-cm5-web`, S1.6 face on `t-cm5-face`, S1.7a voice transport on `t-cm5-voice`) and S1.9 real-engine tests on `t-cm5-server`. Then S1.7b (reducer + controller wiring), S1.8 (End, typed fallback, replay, latency bars), the live voice check (paid: LM's yes per run), M3.
2. #15 T-CM11: S1.1–S1.3 and the D-CM33 prompt follow-up are on main. Running: S1.4 / S1.4b (`brain: createBrain` in `defaultDeps()`, integration tests with the guard, replay end to end). S1.5 is paid and needs LM's yes + a BUDGET.md line.
3. #47 T-LM1: PR #52, waiting for CM's review (D-CM31).
4. D-CM35: when my Stage-1 issues are done I post "Stage 1 done" and stop.

## Blockers / needs from others

- PR #52 needs CM's review before merge.
- A live voice run needs the OpenAI key from MN in the local `.env` and LM's yes for that run (D-MN1). `livekit-server` 1.13.11 and the turn-detector model are installed on this machine since 14:30.

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (1516 tests, 14:25), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
