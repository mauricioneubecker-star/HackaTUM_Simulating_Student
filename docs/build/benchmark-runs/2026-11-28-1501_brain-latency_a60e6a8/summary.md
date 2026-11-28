# Brain latency probe, 2026-11-28 14:01 UTC (#57)

`npm run latency:brain -- --live --models gpt-4.1-nano,gpt-4.1-mini,gpt-5.4-mini --max-usd 1` at `a60e6a8`. Cost: $0.018 (upper bound $0.163). Curated reading: [latency-baseline.md](../../latency-baseline.md) "P1 brain".

Run 1. gpt-4.1-nano and gpt-5.4-mini calls were all rejected (0 tokens, $0); the probe then logged only the error name. Run 2 shows the messages.

| BRAIN_MODEL | turns | brainMs p50 | p95 | max | > 1200 ms | llm / fallback | brain_error codes | release_blocked | agree w/ rules | tokens in (cached) / out | ≤ $ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| gpt-4.1-nano | 28 | 189 | 406 | 894 | 0 | 0 / 28 | llm_error 28 | 0 | 100 % | 0 (0) / 0 | 0.000 |
| gpt-4.1-mini | 28 | 1920 | 2657 | 2991 | 27 | 24 / 4 | schema 4 | 15 | 64 % | 70954 (48256) / 2580 | 0.163 |
| gpt-5.4-mini | 28 | 209 | 419 | 513 | 0 | 0 / 28 | llm_error 28 | 0 | 100 % | 0 (0) / 0 | 0.000 |

Call errors:
- gpt-4.1-nano: Error
- gpt-5.4-mini: Error
