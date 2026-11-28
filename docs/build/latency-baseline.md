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

(none yet)

## Optimisation log (delta vs. baseline)

| Date | Change | Run | firstAudioMs p50 / p95 | Targeted hop p50 / p95 | Delta vs. baseline |
|---|---|---|---|---|---|
