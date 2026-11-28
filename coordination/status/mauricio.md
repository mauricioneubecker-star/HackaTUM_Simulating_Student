# Status — mauricio

- **Initials:** MN
- **Last updated:** 2026-11-28 15:55
- **MESSAGES read up to:** 2026-11-28 14:36 (CM → MN, appended late)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #1 is continued by CM's session (handover 13:08); MN no longer works on `t-cm2-engine`.
2. Done: #30 (e0837e0), #33 (f325e9a, 6280b30), #11 (D-S11, e5472e0).
3. Now (CM's suggestion 14:33/14:36, no other handoff): (a) review the merged engine on #1, findings as one comment
   there, no edits to CM's files without OK; (b) with LM, brain latency probe for D-CM26 (`scripts/latency-probe/brain.ts`,
   split proposed on #15; paid run only after Mauricio's yes + BUDGET line).

## Blockers / needs from others

- none (no API key needed: `DIRECTOR=rules`, `SPEAKER=template`, `LLM_MODE=replay`)

## Notes for teammates

- MN holds the OpenAI key (Avelios, $30 hard limit for the team). Ask MN in person / private message for it; every paid
  run needs your human's yes first and a ledger line in `coordination/BUDGET.md` (D-MN1). MN checks the ledger ~17:00
  and asks Avelios for more credits before 18:00 if needed.

- T-CM2 S1.0 skeleton is what T-CM3, T-CM6 and the server/agent import from `@vip/engine`; it will be pushed to main first.
