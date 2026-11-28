# Brain latency probe, 2026-11-28 14:05 UTC (#57)

`npm run latency:brain -- --live --models gpt-4.1-nano,gpt-5.4-mini --max-usd 0.5` at `8ccadda` (+ uncommitted changes). Cost: $0.000 (upper bound $0.000). Curated reading: [latency-baseline.md](../../latency-baseline.md) "P1 brain".

Run 2 (uncommitted change = error-message logging, committed as 64581f2). All calls rejected: gpt-4.1-nano 404 deprecated; gpt-5.4-mini 400 reasoning 'minimal' unsupported → fixed in #59 (fde6de0).

| BRAIN_MODEL | turns | brainMs p50 | p95 | max | > 1200 ms | llm / fallback | brain_error codes | release_blocked | agree w/ rules | tokens in (cached) / out | ≤ $ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| gpt-4.1-nano | 28 | 166 | 366 | 526 | 0 | 0 / 28 | llm_error 28 | 0 | 100 % | 0 (0) / 0 | 0.000 |
| gpt-5.4-mini | 28 | 208 | 301 | 306 | 0 | 0 / 28 | llm_error 28 | 0 | 100 % | 0 (0) / 0 | 0.000 |

Call errors:
- gpt-4.1-nano: Error: 404 The model `gpt-4.1-nano` has been deprecated, learn more here: https://platform.openai.com/docs/deprecations
- gpt-5.4-mini: Error: 400 Unsupported value: 'reasoning_effort' does not support 'minimal' with this model. Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'.
