# case-factory spike (#128)

Offline prototype: disease registry + persona registry fused by an LLM with a consistency audit. Spike only: no runtime
wiring, nothing in `apps/` or the engine loads `cases/generated/` (the case repository reads `cases/*.case.json`, not
subfolders). Design: #125.

```
npm run case -- generate --disease <id> --row <n> --seed <s> [--live] [--max-usd 1.5] [--model gpt-5.4-mini]
npm run case -- explain  --disease <id> --row <n>
```

- Default is **replay**: every LLM response comes from `cache/<sha256>.json` (committed); a miss is an error.
- `--live` calls OpenAI (paid, needs a yes from CM, see `coordination/BUDGET.md`), writes the cache, logs usage to
  `logs/usage/<day>/cli-case-factory-*.jsonl` (`VIP_WHO`, `VIP_ISSUE`), and aborts before a call that would exceed `--max-usd`.
- Output: `cases/generated/<id>.case.json` + `<id>.lock.json` (input hashes, seed, row, model, prompt versions, cache keys).
- Stage implementations (disease drafting, persona, constraints, fusion, audit) plug in through `src/stages.ts`.
