# Text scenario run, DIRECTOR=rules (#70)
`npm run scenario -w @vip/engine -- --live --max-usd 0.40 --label rules` with `ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=rules` (speaker gpt-5.4-mini), code 3a6f473.
- 10 script/persona runs, 130 turns, 234 852 tokens, **$0.194** (runner estimate; not in `usage.jsonl`). BUDGET line 2026-11-28 #70.
- `npm run eval`: leaks Frank 0, Linda 2 (speaker typo `{F-smoke}`, invented `{A-1}` refs; nothing audible). too_long: Frank 17, Linda 8.
- RUNBOOK §4 (judge): Frank 15/15 rows, Linda 7/7.
- Judge scores and findings: [`../2026-11-28-1615_text-scenarios-judge_3a6f473/`](../2026-11-28-1615_text-scenarios-judge_3a6f473/summary.md).
