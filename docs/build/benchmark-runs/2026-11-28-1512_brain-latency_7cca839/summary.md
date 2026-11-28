# Brain latency probe, 2026-11-28 14:12 UTC (#57)

`npm run latency:brain -- --live --models gpt-5.4-mini --max-usd 0.3` at `7cca839`. Cost: $0.053 (upper bound $0.168). Curated reading: [latency-baseline.md](../../latency-baseline.md) "P1 brain".

Run 3, after the #59 fix (reasoning none).

| BRAIN_MODEL | turns | brainMs p50 | p95 | max | > 1200 ms | llm / fallback | brain_error codes | release_blocked | agree w/ rules | tokens in (cached) / out | ≤ $ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| gpt-5.4-mini | 28 | 1183 | 1686 | 1798 | 13 | 24 / 4 | schema 4 | 8 | 64 % | 71970 (21760) / 2991 | 0.168 |
