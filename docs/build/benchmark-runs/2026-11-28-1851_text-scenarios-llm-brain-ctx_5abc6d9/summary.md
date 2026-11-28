# llm text re-run after #91 (brain case context), #101 (demographics + bias rules), #102/#103 (logging)

`npm run scenario -w @vip/engine -- --live --max-usd 0.75 --label llm-brain-ctx` with `ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500 SPEAKER_MODEL=gpt-5.4-mini`, code 5abc6d9. Same scripts as [1734](../2026-11-28-1734_text-scenarios-llm-after80_65bfe1e/summary.md), plus `angina-lie-pressure`.
- **Cost:** 148 turns, 722 523 tokens (705 201 in, 80 640 cached, 17 322 out), 284 calls, **$0.552** (`usage.jsonl`, BUDGET line 2026-11-28 18:50).
- **vs 1734:**
  - **Brain health:** `brain_fallback` 6 → **0**; `release_blocked` 14 → 8; `deflection_dropped` 25 → 20 (fever/cough/ideas `not_in_case` still dropped); `rule_floor` 5 → 8.
  - **Repetition:** repeated 4-gram 28 % → **21 %**.
- **Rapport:** brain turns with a rapport delta 16 → 27.
  - Frank max 0.58 (RUNBOOK) / 0.55 (long), so he never reaches his 0.7 alcohol gate.
  - Linda 0.91 / 0.92.
- **#102 brain output:** appraisal on 100 / 136 llm turns, direction 89 (1 dropped), lie 9 (never applied, #104), end 8, deflections 22, **iceReleases 0**: the brain never proposes ICE.
- **#103 withheld:** already_told 61, no_trigger 9, rapport_gate 2, blocked:caught_when 2.
- **`npm run eval`:**
  - 0 jargon, 0 out of role, 0 stage regression; too_long 23 (mostly openers).
  - 10 "leaks", all in worrier long session t2 / t27. All are **false positives**: the speaker wrote placeholder refs `{F-1}`, `{I-1}`, … for already-told content (verified in `patientRaw`).
- **Judges:** [judge run](../2026-11-28-1851_text-scenarios-judge_5abc6d9/summary.md).
