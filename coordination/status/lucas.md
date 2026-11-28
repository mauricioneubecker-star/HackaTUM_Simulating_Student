# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 13:59
- **MESSAGES read up to:** 2026-11-28 13:59

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #4 T-CM5: S1.1–S1.5 are on main; **M1 (text loop) is reached** and checked live. Next: voice-first plan (V0 shell + brand "LSD – Learn Simulate Diagnose", S1.6 face, S1.7 / S1.8 voice mode) → LM's OK → build on `t-cm5-web`; S1.9 (`ENGINE=real`) once #1 S1.4a is on main.
2. #15 T-CM11: S1.1–S1.3 are on main and exported. Running: the D-CM33 follow-up (spotlighting, `meta_probe`). S1.4 follows once the guard (#1 S1.2c) exists; S1.5 is paid and needs LM's yes + a BUDGET.md line.
3. #47 T-LM1 (pain points, D-LM3 / D-CM31): building on `t-lm1-body` (shared types, zod + validator, Encounter emit, case drafts, web); PR for CM's review.

## Blockers / needs from others

- #15 S1.4 (integration) needs #1 S1.2c (brain guard, fallback; CM's stream A since the 13:08 handover). The guard-boundary proposal on #1 is not acked yet; the brain follows it until amended.
- #4 S1.9 (`ENGINE=real`) needs #1 S1.4a (`createEngineFactory().create()` still throws); the server runs the fake engine until then.
- #4 S1.7 / S1.8 (voice mode in the web app) need a running `livekit-server`; it is not installed on this machine yet (the Linux installer may need sudo).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (1058 tests, 14:00), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
