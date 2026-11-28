# llm text acceptance re-run after #80 (rule floor) and #74 (tics)

`npm run scenario -w @vip/engine -- --live --max-usd 0.60 --label llm-after80` with `ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500`, code 65bfe1e (#80 98eef2b, #74 e768859). Same scripts as [1640](../2026-11-28-1640_text-scenarios-llm-after71_cd69064/summary.md).
- 130 turns, 614 849 tokens (598 157 in, 51 072 cached, 16 692 out), 250 calls, **$0.489** (`usage.jsonl`, BUDGET line 2026-11-28 17:34).
- **#80 acceptance:**
  - Linda RUNBOOK: the caught lie works. At turn 4, `F-alcohol` goes untruth → corrected and `I-concern` is released, both via `rule_floor`. Rapport reaches 0.77, crossing the 0.7 gate.
  - Frank no longer saturates. RUNBOOK rapport ends at 0.55; long session max 0.59, end 0.56 (before #80 it drifted to ~0.9).
  - `rule_floor` fired 5 times (F-pain, F-alcohol ×2, I-concern ×2).
- **Brain health:**
  - 6 `brain_fallback` in 130 turns (4.6 %, 0 timeouts): 4 `brain_error:schema:releases.N.toStage`, 1 `schema:iceReleases.0`, 1 `invalid_json`; 2 `brain_lenient`.
  - 14 `release_blocked`, mostly in the long sessions; 1 `stage_coerced`.
- **#74 tics** (`npm run repetition`, 120 replies): same opening 3 %, repeated 4-gram **28 %** (1707 rules run: 39 %, 1601: 42 %). Linda's "i'm sorry i know" is still ×4 in the long session.
- **`npm run eval`:** 0 jargon, 0 out of role, 0 stage regression. too_long 18 (Frank 13, mostly the opener). 1 leak: worrier repeat turn 3 says the smoking amount with a wrong ref id (`unexpected_ref:F-smoke`), the same "asked again" pattern as 1601/1707.
- Eval reports: [`eval/`](eval/). Not judged by Claude subagents this time; the event counts and the RUNBOOK rows above are the acceptance.
