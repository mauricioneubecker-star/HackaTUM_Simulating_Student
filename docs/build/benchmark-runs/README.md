# Benchmark and probe runs (D-CM40)

One committed folder per run, so results are reproducible and shared instead of living in one laptop's gitignored
`logs/`. The curated readings stay in [`../latency-baseline.md`](../latency-baseline.md) (latency) and
[`../benchmark-baseline/`](../benchmark-baseline/README.md) (conversation benchmark); they link here.

## Layout

```text
docs/build/benchmark-runs/
  README.md                                  # this file: rules + index
  <YYYY-MM-DD-HHMM>_<kind>_<sha7>/           # local start time, kind, git SHA the run used
    meta.json                                # sha (+ dirty flag), command line, env (DIRECTOR, LLM_MODE, models, timeouts),
                                             # case / personas, cost: upper bound + actual (usage.jsonl), BUDGET line ref, notes
    results.json                             # raw output of the run (e.g. the probe's JSON)
    summary.md                               # 5–10 lines: table + reading, link back to the curated doc
```

`kind`: `brain-latency` · `voice-latency` · `conversation` · … (lower-case, hyphens).

## How to add a run

- Brain latency probe: `npm run latency:brain -- … --record` writes the folder itself (`scripts/latency-probe/runFolder.ts`;
  other probes can reuse `writeRunFolder`).
- Other runs: create the folder by hand with the three files.
- **Paid runs:** BUDGET line before the run (D-MN1), afterwards append the usage to `coordination/usage.jsonl` and fill
  `actualUsd` from `npm run usage` (we cannot see the key's dashboard).
- **No secrets:** `writeRunFolder` refuses `sk-…` keys; for hand-made folders run
  `grep -rE 'sk-[A-Za-z0-9_-]{20,}' docs/build/benchmark-runs/` before committing. Case content and prompts are fine.
- Add a row to the index below.

## Index

| Run | Kind | Issue | What | Result | Cost |
|---|---|---|---|---|---|
| [2026-11-28-1501_brain-latency_a60e6a8](2026-11-28-1501_brain-latency_a60e6a8/summary.md) | brain-latency | #57 | 3 brain models × RUNBOOK §4 × Frank + Linda | gpt-4.1-mini p50 1920 ms; nano and 5.4-mini rejected | $0.018 |
| [2026-11-28-1505_brain-latency_8ccadda](2026-11-28-1505_brain-latency_8ccadda/summary.md) | brain-latency | #57 | rerun of the two rejected models with error messages | nano deprecated; 5.4-mini 400 on reasoning "minimal" (#59) | $0.00 |
| [2026-11-28-1512_brain-latency_7cca839](2026-11-28-1512_brain-latency_7cca839/summary.md) | brain-latency | #57 | gpt-5.4-mini after the #59 fix | p50 1183 / p95 1686 ms, 13/28 > 1200 ms, 4 schema fallbacks | $0.053 |
