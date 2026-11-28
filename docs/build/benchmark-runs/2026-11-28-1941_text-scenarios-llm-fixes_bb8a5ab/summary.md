# llm text re-run after #114 to #118 fixes (#123)

`npm run scenario -w @vip/engine -- --live --label llm-fixes-1851` with `SPEAKER=llm LLM_MODE=live DIRECTOR=llm BRAIN_MODEL=gpt-5.4-mini SPEAKER_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500`, code bb8a5ab. Same 7 scripts x 2 personas as [1851](../2026-11-28-1851_text-scenarios-llm-brain-ctx_5abc6d9/summary.md). **No judges ran**, so #118 (tone) is unverified.
- **Cost:** $0.55 (`logs/usage/2026-11-28/scenario-9bceb324.jsonl`).
- **Counts:** reproduce with `python3 docs/build/benchmark-runs/2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/compare.py`; output in [`compare.out.txt`](compare.out.txt). Eval reports in `eval/`, repetition in `repetition.txt`.

| Issue | 1851 | 1941 | Verdict |
|---|---|---|---|
| #114 Frank alcohol lie | Frank rapport max 0.58, never reaches the 0.7 gate | Frank RUNBOOK max 0.50, long session 0.65; alcohol stage untruth t7 / t11, **corrected t13** (long session) | still below 0.7; correction path reached once |
| #115 ICE proposed | iceReleases 0 | **17** (I-idea, I-expect, I-concern appear in 9 of 12 sessions) | fixed |
| #116 F-breath on fever/cough | RUNBOOK row 13 released F-breath (rule_floor) | row 13 releases nothing, no events | fixed |
| #117 placeholder refs | unexpected_ref 5, 10 eval "leaks" | unexpected_ref 0, leaks 0 | fixed |
| #118 irritated for anxious | not measured | irritated-affect turns: worrier 0 in all sessions; downplayer 0 to 4 | needs judges |
| #91 case context | deflection_dropped 20 | deflection_dropped 3, deflection_redundant 9 | holds |

- **Other:** brain_fallback 0 / 148, release_blocked 8 to 21, repeated 4-gram 21 % (1851) to 24 %, brain cache 19.5 % to 22.7 %, speaker cache 0 %.
