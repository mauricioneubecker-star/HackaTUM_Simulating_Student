# Text scenario check after #74 (persona tics), DIRECTOR=rules

`npm run scenario -w @vip/engine -- --live --max-usd 0.40 --label rules-after74` with `SPEAKER=llm SPEAKER_MODEL=gpt-5.4-mini LLM_MODE=live DIRECTOR=rules`, code 20150c4 (prompt change dc26b70). Same scripts as [1601](../2026-11-28-1601_text-scenarios-rules_3a6f473/summary.md).
- 10 script/persona runs, 130 turns, 245 033 tokens, **$0.201** (`usage.jsonl`, BUDGET line 2026-11-28 17:07 #74).
- `npm run repetition` (120 replies, before 1601 → after): same opening **8 % → 3 %**, repeated 4-gram **42 % → 39 %**.
  Frank RUNBOOK 43 % → 14 %; Frank long session 32 % → 38 %; Linda long session 74 % → 71 %
  ("could you tell me if" ×8, "keep thinking it could" ×5: the tic came back every ~4 replies, just after leaving the
  4-reply avoid window → fixed after this run: tics over the last 12 replies, merged, listed first).
- `npm run eval`: too_long 25 → 15; leaks 2 → 4 lines, all one sentence (Linda long session turn 30, smoking asked
  again; same pattern as 1601's repeat turn 3: director side, not the prompt); jargon 1 (patient repeats the student's
  "dyspnoea" and says she doesn't know the word: in character).
- Eval reports: [`eval/`](eval/).
