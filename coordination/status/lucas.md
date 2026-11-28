# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 11:35
- **MESSAGES read up to:** 2026-11-28 11:27

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #4 T-CM5: plan S1.1 + S1.2 (server: health, cases, text sessions + SSE through `createEncounter`) → issue comment → OK → build on branch `t-cm5-web`. In parallel: show 2–3 look options (D-CM22) before S1.3.
2. #15 T-CM11: plan S1.1–S1.3 (`BrainDecisionSchema` / `parseBrainDecision`, `buildBrainMessages`, `createBrain` with an inline fake `LlmClient`) → issue comment → OK → build on branch `t-cm11-brain`.

## Blockers / needs from others

- #4 S1.9 (`ENGINE=real`) needs #1 (`createEngineFactory`, `FileCaseRepository`, `toCaseSummary`, `loadEngineConfig`, `createTurnLogger`); until then the server uses small local shims with the same signatures.
- #4 S1.7 / S1.8 (voice mode) need #3's agent. #15 S1.4 needs #1 S1.2c (brain guard) and #2's `FakeLlmClient`.
- `livekit-server` is not installed on this machine yet (the Linux installer may need sudo); only voice mode needs it.

## Notes for teammates

- This session coordinates subagents: one worktree per issue; inside #4 the server (`apps/server`) and the web app (`apps/web`) run as two parallel streams.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `SKIP_LIVEKIT=1 SKIP_MODELS=1 npm run setup` and `npm run check` are green on main (143 tests, 11:30), so the lockfile works on Linux x64.
