# Text scenario re-run, DIRECTOR=llm after the #71 fix (main cd69064)
This is the same command as the first llm run ([text-eval.md](../../text-eval.md) §2), 130 turns, **$0.481** (runner estimate).
| | rules | first llm | this run |
|---|---|---|---|
| RUNBOOK rows, Frank (yes/partial/no) | 15/0/0 | 10/1/4 | 14/1/0 |
| RUNBOOK rows, Linda | 7/0/0 | 3/1/3 | 4/2/1 |
| consistency (judge mean) | 1.95 | 1.68 | 2.00 |
| `release_blocked` (`illegal_step`) | 0 | 43 (37) | 6 (1), all correct |
| brain fallbacks | – | 5 (4 schema) | 10 (all schema, 0 timeouts) |
- There are no more false denials and no spoken labels.
- **Still open:**
  - Linda #8: the lie is not caught and I-concern is never released.
  - Rapport saturates (Linda 1.00, Frank 0.96).
  - The "wife" / "sorry … serious" tics remain (#64).
  - Schema errors (the raw output isn't logged).
- Judge: `judge/judge-llm2.json` (Claude Sonnet, rubric in text-eval.md §4). The judge recommends `rules` for the scripted demo.
