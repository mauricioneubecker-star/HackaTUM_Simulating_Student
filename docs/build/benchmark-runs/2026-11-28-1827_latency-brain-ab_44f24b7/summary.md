# #83 latency A/B, brain probe, levers off vs on (2026-11-28 17:27 UTC)

`brain.ts --live --models gpt-5.4-mini --max-usd 0.3 --gap-ms 6000` at `44f24b7`, run back to back from one laptop. A = `BRAIN_EARLY_RESOLVE=0 LLM_KEEPALIVE_MS=0 LLM_WARMUP=0`, B = defaults. 28 brain calls each. Cost $0.142 (list prices, both runs). Curated: [latency-baseline.md](../../latency-baseline.md) "P2 #83 A/B".

| | A off | B on | delta |
|---|---|---|---|
| brainMs p50 / p95 / max (ms) | 1418 / 1880 / 2370 | 1156 / 1474 / 1561 | -262 / -406 / -809 |
| > 1200 ms | 28 | 14 | |
| first token p50 (ms) | 990 | 804 | -185 |
| whole LLM call p50 (ms) | 1415 | 1271 | -143 |
| turns resolved >50 ms before the stream ended (early resolve) | 0 | 16 | |
| llm / fallback | 26 / 2 | 27 / 1 | |

Caveats: n = 28 per arm, one pair of runs, one network, so the model's own variance (first token alone moved -185 ms) is mixed into the delta; treat it as direction, not a precise gain. The probe does not surface the `brain_early` event (0 counted in both), so early resolve is shown indirectly: in B brainMs ended a median 83 ms before the call finished, on 16/28 turns; in A on 0. `brain_early_mismatch`: 0 in both console logs. New connections are not measurable in the probe (no hook). Warm-up (`LLM_WARMUP`) is an agent session hook and is not exercised; keep-alive is exercised (6 s gaps, above Node's 4 s default). Cached input tokens differ by chance (A 2688, B 0).
