# Status — mauricio

- **Initials:** MN
- **Last updated:** 2026-11-28 15:35
- **MESSAGES read up to:** 2026-11-28 15:08

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #1 is continued by CM's session (handover 13:08); MN no longer works on `t-cm2-engine`.
2. Done: #30 (e0837e0), #33 (f325e9a, 6280b30), #11 (D-S11, e5472e0).
3. Done: engine review on #1 (5 low findings), #56 leak check in npm run check (a10d99a), #59 modelParams
   gpt-5.x → reasoning none (fde6de0).
4. Done: #57 brain probe (results in docs/build/latency-baseline.md "P1 brain", numbers on #15).
5. #58 code on main (73ea9eb), status:review until the next live run (#32 probe set) confirms it.
6. Done: #8 case schema §1 AGREED (009c571, D-MN2); #62 run folders + cost tracker `npm run usage` / coordination/usage.jsonl
   (af5c315); #61 doc audit (4 commits, bigger findings listed on #61). Open: #58 live check only.

## Blockers / needs from others

- none (no API key needed: `DIRECTOR=rules`, `SPEAKER=template`, `LLM_MODE=replay`)

## Notes for teammates

- MN holds the OpenAI key (Avelios, $30 hard limit for the team). Ask MN in person / private message for it; every paid
  run needs your human's yes first and a ledger line in `coordination/BUDGET.md` (D-MN1). MN checks the ledger ~17:00
  and asks Avelios for more credits before 18:00 if needed.

- T-CM2 S1.0 skeleton is what T-CM3, T-CM6 and the server/agent import from `@vip/engine`; it will be pushed to main first.
