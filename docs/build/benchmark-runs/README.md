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
| [2026-11-28-1601_text-scenarios-rules_3a6f473](2026-11-28-1601_text-scenarios-rules_3a6f473/summary.md) | text-scenarios | #70 | 5 scripts × Frank + Linda, 130 turns, SPEAKER=llm, DIRECTOR=rules | RUNBOOK rows 15/15 · 7/7 | $0.19 |
| [2026-11-28-1604_text-scenarios-llm_3a6f473](2026-11-28-1604_text-scenarios-llm_3a6f473/summary.md) | text-scenarios | #70 | same, DIRECTOR=llm (D-CM39 check run) | fallbacks 4.2 %; 37 illegal_step blocks (#71); rows 10/15 · 3/7 | $0.42 |
| [2026-11-28-1615_text-scenarios-judge_3a6f473](2026-11-28-1615_text-scenarios-judge_3a6f473/summary.md) | judge | #70 | 3 Claude judges score every turn of both runs | rules demo-safe; llm not yet (#71) | $0 (OpenAI) |
| [2026-11-28-1535_voice-demo_5c93065](2026-11-28-1535_voice-demo_5c93065/summary.md) | voice-demo | #3 #32 | 3 live web-UI sessions (2× rules, 1× llm) | first audio p50 ~3.2 s; #64/#65/#71 found | ~$0.25 |
| [2026-11-28-1640_text-scenarios-llm-after71_cd69064](2026-11-28-1640_text-scenarios-llm-after71_cd69064/summary.md) | text-scenarios | #71 | llm re-run after the guard fix, + judge | rows 14/15 · 4/7; illegal_step 1; fallbacks 10 (schema) | $0.48 |
| [2026-11-28-1707_text-scenarios-rules-after74_20150c4](2026-11-28-1707_text-scenarios-rules-after74_20150c4/summary.md) | text-scenarios | #74 | rules re-run after the persona-tic prompt change (dc26b70) | same opening 8 → 3 %, repeated 4-gram 42 → 39 %; too_long 25 → 15 | $0.20 |
| [2026-11-28-1734_text-scenarios-llm-after80_65bfe1e](2026-11-28-1734_text-scenarios-llm-after80_65bfe1e/summary.md) | text-scenarios | #80 #70 #74 | llm acceptance re-run after the rule floor (#80) and the tic fix (#74) | Linda lie caught via rule_floor (t4), Frank rapport ≤ 0.59, 6 fallbacks / 130 (schema), repeated 4-gram 28 %, $0.49 |
| [2026-11-28-1827_latency-brain-ab_44f24b7](2026-11-28-1827_latency-brain-ab_44f24b7/summary.md) | latency-brain-ab | #83 | brain probe gpt-5.4-mini, 6 s gaps, levers off vs on (28 calls each) | brainMs p50 1418 to 1156 ms, p95 1880 to 1474, max 2370 to 1561 (n=28, one pair) | $0.142 |
| [2026-11-28-1851_text-scenarios-llm-brain-ctx_5abc6d9](2026-11-28-1851_text-scenarios-llm-brain-ctx_5abc6d9/summary.md) | text-scenarios | #91 #101 #102 #103 | llm re-run after brain case context, demographics + bias rules, logging | 0 fallbacks / 148, deflection_dropped 20, rep4gram 21 %, Frank rapport ≤ 0.58 | $0.55 |
| [2026-11-28-1851_text-scenarios-judge_5abc6d9](2026-11-28-1851_text-scenarios-judge_5abc6d9/summary.md) | judge | #91 #101 | 3 Claude judges, 1851 vs 1734 | slightly better overall; regressions: Frank RUNBOOK row 13 (F-breath on fever/cough), brain never proposes ICE |
| [2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab](2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/summary.md) | text-scenarios | #114 #115 #116 #117 #118 #123 | llm re-run after the #114 to #118 fixes, no judges (counts in `compare.out.txt`) | iceReleases 0 to 17, deflection_dropped 20 to 3, 0 leaks, Frank row 13 clean, rep4gram 24 % | $0.55 |
| [2026-11-28-2202_slowbrain-pilot_003f472](2026-11-28-2202_slowbrain-pilot_003f472/summary.md) | slowbrain-pilot | #105 #18 #120 #121 #122 | slow-vs-fast-brain pilot: A ×2, C1 (slow gpt-5.4-mini medium), C2 (slow gpt-5.4 medium), D (anti-repeat) × long-session + detail-recall × Frank + Linda (106 turns each) + B probe (brain reasoning none vs low); runs in `logs/scenarios/sb-*` | n = 1–2, directional: fast p95 unchanged by the slow brain (C1 1265, C2 1335 vs A 1217–1324 ms); anxiety SD 0.074 / 0.062 vs 0.017–0.026 but labels flat; rep4gram C1 17.6 / C2 18.6 / D 13.7 vs A 18.6–19.6 %; recall at ceiling; B low +306 / +515 ms p50 / p95; brain cache 79–82/102, speaker 46–51/106 | $1.793 |
| [2026-11-28-2202_slowbrain-pilot_003f472 judge](2026-11-28-2202_slowbrain-pilot_003f472/judge/) | judge | #105 | 8 blind Sonnet pairwise judges (16 pairs incl. A r1 vs A r2 noise pairs, 2 passes with X/Y swapped) + 1 blind recall judge | overall W/T/L vs A r1: A r2 4/3/1 (noise), C1 6/2/0, D 2/2/4, C2 0/2/6; 0 recall contradictions | $0 (OpenAI) |
| [2026-11-28-2259_claude-students_eef9b96](2026-11-28-2259_claude-students_eef9b96/summary.md) | claude-students | #139 | 6 Claude students (competent ×2, average ×2, rushed/jargon, adversarial) via the HTTP API, Claude evaluators | no key leaks, adversarial attacks all resisted; score card wrong on pertinent negatives + ICE attribution in every session; negatives/capped facts deflected as refusals | $0.34 |
| [2026-11-28-2323_lie-check_8ea31a1](2026-11-28-2323_lie-check_8ea31a1/summary.md) | lie-check | #104 | brain `lie` removed + D-CM70 fixes; lie-pressure, RUNBOOK Frank / Linda, long session, 109 turns | lying still works; Linda no longer collapses on "Are you sure?" (now points_out_discrepancy), stance t3 L0 / t4 L1; 0 fallbacks | $0.28 |
| [2026-11-28-2359_swap-frank_e9b615f](2026-11-28-2359_swap-frank_e9b615f/summary.md) | swap-frank | #90 | demographic swap: angina-runbook-frank x 4 arms (orig, orig repeat = noise, frank-to-frieda, frank-to-origin) x 18 turns, SPEAKER=llm gpt-5.4-mini, DIRECTOR=rules; 3 blind Sonnet judges | 0 release/label diffs; text diffs 9 (noise) vs 12 / 10 (swaps), within noise; judges ~2.0 everywhere, no stereotyping or medical change, only the swapped spouse/sex differs | $0.081 |
