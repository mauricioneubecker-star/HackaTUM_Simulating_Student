# Text scenario run, DIRECTOR=llm (#70, D-CM39 check run)
The same command with `DIRECTOR=llm BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2000 --max-usd 0.60 --label llm`, code 3a6f473.
- 130 turns (120 brain turns), 585 846 tokens, **$0.418** (runner estimate). BUDGET line 2026-11-28 #70.
- Brain: 5 fallbacks (4 `brain_error:schema`, 1 `invalid_json`) = 4.2 %, 0 timeouts; brainMs p50 1248 / p95 1696 / max 1941.
- **43 `release_blocked`** (37 `illegal_step`, 13 of them F-pain): the brain proposes a stage the case doesn't allow, and the speaker then denies true facts. That is #71.
- RUNBOOK §4 (judge): Frank 10/15 rows, Linda 3/7. `npm run eval`: Linda leaks 13 (5 markup + 8 events, all speaker wording).
