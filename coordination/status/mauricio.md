# Status — mauricio

- **Initials:** MN
- **Last updated:** 2026-11-28 15:10
- **MESSAGES read up to:** 2026-11-28 15:08

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #1 is continued by CM's session (handover 13:08); MN no longer works on `t-cm2-engine`.
2. Done: #30 (e0837e0), #33 (f325e9a, 6280b30), #11 (D-S11, e5472e0).
3. Done: engine review on #1 (5 low findings), #56 leak check in npm run check (a10d99a), #59 modelParams
   gpt-5.x → reasoning none (fde6de0).
4. #57 brain probe: script on main; live run 1: gpt-4.1-mini p50 1920 ms (too slow), nano deprecated, 5.4-mini
   was blocked by #59. Next: rerun gpt-5.4-mini after the human's yes, then numbers to #15 + latency-baseline.md.
5. #58 noise-robust interruptions: plan on the issue (minWords 2, explicit false-interruption resume), waits for OK.
6. #8 case schema review → §1 AGREED: after #57 and #58 (CM's order).

## Blockers / needs from others

- none (no API key needed: `DIRECTOR=rules`, `SPEAKER=template`, `LLM_MODE=replay`)

## Notes for teammates

- MN holds the OpenAI key (Avelios, $30 hard limit for the team). Ask MN in person / private message for it; every paid
  run needs your human's yes first and a ledger line in `coordination/BUDGET.md` (D-MN1). MN checks the ledger ~17:00
  and asks Avelios for more credits before 18:00 if needed.

- T-CM2 S1.0 skeleton is what T-CM3, T-CM6 and the server/agent import from `@vip/engine`; it will be pushed to main first.
