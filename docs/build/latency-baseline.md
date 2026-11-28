# Latency baseline (per hop)

> Owner: T-CM6 (fills the template, keeps the table), every task that changes latency adds a row.
> Plan and field definitions: [`README.md`](README.md) §9 "Latency tracking per hop"; contract: CONTRACTS §2 0.3.3,
> §3 0.2.5, §5 0.1.6. Numbers come from `npm run latency` (reads `logs/**/*.jsonl`). t0 = end of student speech (voice) or
> request arrival (text). All values ms. Target (H-10, D-CM17): p50 `firstAudioMs` <= 2000 with `DIRECTOR=rules`, <= 2500 with `DIRECTOR=llm`; ~1300 = stretch (the original target, kept). The one approved paid probe (<= $3, `scripts/latency-probe/`, T-CM3 S1.7, research 15 §6) writes its results under "Runs" as run P1.

## Protocol

1. Script: the 10 questions of the RUNBOOK "Demo script", angina / P-downplayer first, then a second persona; same
   headset, same network, quiet room. Turn 0 (opener) is reported separately.
2. Run order: R1 fake engine text -> R2 fake engine voice (M1v) -> R3 real `DIRECTOR=rules` `SPEAKER=template` ->
   R4 real `DIRECTOR=rules` `SPEAKER=llm` (human yes) -> R5 `DIRECTOR=llm` (after the brain probe, human yes) ->
   R6 pipeline A (T-CM10 S1.4).
3. Record: copy the `npm run latency` table below, fill the header, commit the log path (logs are gitignored: keep the
   session ids), add a one-line summary to your `coordination/status/<name>.md`.
4. The first complete run of each kind is its **baseline**. Every later optimisation adds a run and states
   the delta (p50 and p95 of `firstAudioMs` and of the hop it targets) against that baseline.
5. Paid runs need the usual budget yes; never run them just to fill the table.

## Run template (copy per run)

| Field | Value |
|---|---|
| Run id / date | R? / YYYY-MM-DD |
| Git SHA | |
| Pipeline (cascade / realtime / text) | |
| Director (`DIRECTOR`, `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS`) | |
| Speaker (`SPEAKER`, model) | |
| STT / TTS model + provider | |
| Persona, case | |
| Network / headset | |
| Turns (n, excl. turn 0), fallbacks (`brain_fallback`) | |
| Session ids / log files | |

| Hop | n | p50 | p95 | max | Note |
|---|---|---|---|---|---|
| endpointingMs | | | | | |
| sttMs | | | | | |
| handoffMs | | | | | |
| brainMs | | | | | |
| guardMs | | | | | |
| actorFirstTokenMs | | | | | |
| firstSentenceMs | | | | | |
| ttsFirstAudioMs | | | | | |
| unaccounted (firstAudioMs - sum of hops) | | | | | |
| **firstAudioMs** | | | | | |
| totalMs | | | | | |

## Runs

### R1 - fake engine, text (plumbing check)

| Field | Value |
|---|---|
| Run id / date | R1 / 2026-11-28 |
| Git SHA | 80bf493 + the S1.1c commit (scripts/latency*.ts) |
| Pipeline (cascade / realtime / text) | text |
| Director (`DIRECTOR`, `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS`) | rules, no brain |
| Speaker (`SPEAKER`, model) | fake engine (`@vip/shared/testing`), word-by-word stream with 15 ms delay per word |
| STT / TTS model + provider | none (text) |
| Persona, case | P-downplayer (RUNBOOK §4 #1-#14), then P-worrier (L subset #1, 5, 7, 8, 9, 14); angina-stable-001 |
| Network / headset | none (in process, offline) |
| Turns (n, excl. turn 0), fallbacks (`brain_fallback`) | 14 + 6 = 20, 0 |
| Session ids / log files | `logs/2026-11-28/r1-P-downplayer-1795861644150.jsonl`, `logs/2026-11-28/r1-P-worrier-1795861646389.jsonl` (driver: `npm run latency:r1`, `scripts/latency-r1.ts`) |

Student turns (turn >= 1), both personas pooled (`npm run latency -- --by pipeline`; the default output groups per persona):

| Hop | n | p50 | p95 | max | Note |
|---|---|---|---|---|---|
| endpointingMs | 0 | - | - | - | text: no audio marks |
| sttMs | 0 | - | - | - | text |
| handoffMs | 20 | 0 | 0 | 0 | in-process call |
| brainMs | 0 | - | - | - | engine hops ~ 0 / absent: the fake engine reports no brain/guard timings |
| guardMs | 0 | - | - | - | as above |
| actorFirstTokenMs | 0 | - | - | - | as above |
| firstSentenceMs | 0 | - | - | - | mark `firstSentenceReady` exists, but there is no `actorRequest` mark to subtract |
| ttsFirstAudioMs | 0 | - | - | - | text |
| unaccounted (firstAudioMs - sum of hops) | 20 | 16 | 17 | 23 | = firstAudioMs, no hops present |
| **firstAudioMs** | 20 | 16 | 17 | 23 | fake stream delay (15 ms per word), not a real number |
| totalMs | 20 | 96 | 223 | 372 | fake stream length |

Turn 0 (opener): firstAudioMs 16 / 16, totalMs 160 (P-downplayer) and 257 (P-worrier).
Reproduce: `npm run latency:r1 && npm run latency -- --by pipeline`.

### P1 brain - brain-only latency probe (MN, #57, 2026-11-28)

Brain hop only (`brainMs` = time to a parsed, guarded decision); no STT / actor / TTS. `npm run latency:brain --
--live --models …` (`scripts/latency-probe/brain.ts`): real engine, `DIRECTOR=llm`, `SPEAKER=template`, RUNBOOK §4
lines (14 student turns) × P-downplayer + P-worrier = 28 brain calls per model, probe timeout 10 s (true latency),
laptop on the venue network. Raw JSON: run folders in [`benchmark-runs/`](benchmark-runs/README.md) (#62). Git SHA 7cca839 (#59 fix in).

| BRAIN_MODEL (reasoning) | n | brainMs p50 | p95 | max | > 1200 ms | first token p50 | out tok/call | llm / fallback | brain_error | release_blocked | same releases as rules | cached input |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gpt-5.4-mini (none) | 28 | 1183 | 1686 | 1798 | 13 | 711 | 107 | 24 / 4 | schema 4 | 8 | 64 % | 30 % |
| gpt-4.1-mini (temp 0) | 28 | 1920 | 2657 | 2991 | 27 | 598 | 92 | 24 / 4 | schema 4 | 15 | 64 % | 68 % |
| gpt-4.1-nano | – | – | – | – | – | – | – | – | 404 deprecated | – | – | – |

Reading: with `BRAIN_TIMEOUT_MS=1200` about half the gpt-5.4-mini turns would fall back to the rules; the time after
the first token (~0.5 s for ~100 output tokens) is the lever (smaller decision JSON). 4/28 schema rejections per
model (`schema`) need a look at the brain output (T-CM11). Brain + actor + TTS in series will likely exceed the
2.5 s p50 target (H-10); `DIRECTOR=llm` as default is a human decision (D-CM26).

### P2 #83 A/B - levers off vs on (CM, 2026-11-28)

Brain probe, gpt-5.4-mini, `--gap-ms 6000` (keep-alive only matters with gaps over 4 s), 28 calls per arm, run back to back from one laptop; A = `BRAIN_EARLY_RESOLVE=0 LLM_KEEPALIVE_MS=0 LLM_WARMUP=0`, B = defaults. Run folder: [2026-11-28-1827_latency-brain-ab_44f24b7](benchmark-runs/2026-11-28-1827_latency-brain-ab_44f24b7/summary.md). Cost $0.142.

| | A off | B on | delta |
|---|---|---|---|
| brainMs p50 / p95 / max | 1418 / 1880 / 2370 | 1156 / 1474 / 1561 | -262 / -406 / -809 |
| > 1200 ms | 28 | 14 | |
| first token p50 | 990 | 804 | -185 |
| turns resolved early (indirect) | 0 | 16 | |

Reading: direction matches the expectation (early resolve cuts the tail after the first tokens; keep-alive saves handshakes), but first token alone moved -185 ms, so part of the delta is model/network variance (n = 28, one pair). The probe does not surface `brain_early` events (indirect evidence only: brainMs ended before the stream did on 16/28 turns in B, 0 in A); no `brain_early_mismatch`. Warm-up is an agent hook and not exercised. A repeat pair would be needed for a firm number.

## Optimisation log (delta vs. baseline)

| Date | Change | Run | firstAudioMs p50 / p95 | Targeted hop p50 / p95 | Delta vs. baseline |
|---|---|---|---|---|---|
| 2026-11-28 | #83 levers 1-3 (`LLM_KEEPALIVE_MS`, `LLM_WARMUP`, `BRAIN_EARLY_RESOLVE`), not yet measured live | - | - | expected: first LLM call of a turn -45-80 ms (handshake, free `curl`/fetch check to api.openai.com from a good network: cold 220-320 ms vs warm 176-241 ms for a 401); brainMs -0.1-0.2 s (`reason` ~15-20 of ~107 output tokens, P1) | needs a paid run (#83) |

### Prompt-cache prefix (#83 lever 4, free, offline)

`npx tsx scripts/latency-probe/prefix-size.ts` (real engine, `DIRECTOR=llm`, `SPEAKER=llm`, replay client, 8 demo
questions per persona, tokens = chars / 4). Brain system prefix 2,352-2,454 tokens, common prefix of consecutive brain
requests 2,375-2,712 (7/7 turns >= 1,024 per persona). Actor system prefix 1,216-1,289, common prefix 919-1,547:
>= 1,024 on every turn except opener -> turn 1 on two personas (the system prompt differs there, ~3,750 chars in), the
history is append-only after that. Both prefixes already exceed the 1,024-token cache minimum, so no reordering is
needed; the actor is close to it (with a real o200k count it may be ~1,100). P1 saw cached 21,760 / 71,970 brain input
tokens (30 %): caching works but routing is best-effort; Stage-2 option: `prompt_cache_key` per session and kind
(openai 6.49.0 `ChatCompletionCreateParams.prompt_cache_key`, needs an additive `LlmRequest` field).
