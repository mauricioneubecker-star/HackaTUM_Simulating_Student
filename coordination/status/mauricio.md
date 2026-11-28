# Status — mauricio

- **Initials:** MN
- **Last updated:** 2026-11-28 11:25
- **MESSAGES read up to:** 2026-11-28 11:30 (incl. CM → MN 11:14: add the Encounter export line to the S1.0 skeleton)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #1 T-CM2 engine core: plan checkpoint S1.0 (compiling skeleton: `src/index.ts`, `engine/deps.ts`, `findRepoRoot`, `loadEngineConfig`, `createLlmClient`) → issue comment → OK → build.
2. Then S1.1 onwards in brief order (`docs/build/T-CM2-engine-core.md`).

## Blockers / needs from others

- none (no API key needed: `DIRECTOR=rules`, `SPEAKER=template`, `LLM_MODE=replay`)

## Notes for teammates

- MN holds the OpenAI key (Avelios, $30 hard limit for the team). Ask MN in person / private message for it; every paid
  run needs your human's yes first and a ledger line in `coordination/BUDGET.md` (D-MN1). MN checks the ledger ~17:00
  and asks Avelios for more credits before 18:00 if needed.

- T-CM2 S1.0 skeleton is what T-CM3, T-CM6 and the server/agent import from `@vip/engine`; it will be pushed to main first.
