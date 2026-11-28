# Slow-brain experiment (#105, #18)

Design of the measured comparison; the measurement kit is `scripts/slowbrain-metrics.ts` (`npm run slowbrain-metrics`)
and the script `packages/engine/evals/angina-detail-recall.json`. Lie-stance ownership stays out of scope (#104): the
slow brain must never touch the lie stance.

## 1. Hypothesis

The fast brain (gpt-5.4-mini, reasoning `none`, p50 920 / p95 1174 ms in the 1941 run) stays low-latency. A **slow brain**
running off the critical path (every few turns, result applied on a later turn) adds what the fast brain cannot do per
turn: a mood arc over the session, agenda variety, anti-repetition notes and a memory of improvised details. The claim to test:
the slow brain buys session-level quality cheaper (in latency) than giving the fast brain more reasoning (arm B).

## 2. Arms and environment

All arms are chosen by env vars only; unset = arm A. Common base (as in the 1941 run):
`ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm SPEAKER_MODEL=gpt-5.4-mini BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500`.

| Arm | What | Extra env |
|---|---|---|
| A | baseline: fast brain reasoning `none`, no slow brain | none |
| D | A + deterministic anti-repetition list (patient's most repeated 3/4-grams) given to the speaker, no extra LLM call | `SPEAKER_ANTI_REPEAT=on` |
| B | fast brain reasoning `low`, no slow brain | `BRAIN_REASONING=low` |
| C1 | A + slow brain gpt-5.4-mini, reasoning medium | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4-mini SLOW_BRAIN_REASONING=medium` |
| C2 | A + slow brain gpt-5.4 (OpenAI pricing page, read 2026-11-28: $2.50 in / $0.25 cached / $15.00 out per 1M tokens, standard, <272K context) | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4 SLOW_BRAIN_REASONING=medium` |

The switch names are the engine's (`docs/build/README.md` env table); every arm's resolved switches are recorded in
`meta.json` `switches`, defaults included. gpt-5.4 is in `packages/shared/src/pricing.ts`. `SLOW_BRAIN_EVERY` (default 3)
and `SLOW_BRAIN_TIMEOUT_MS` (default 20000) stay at default in all arms.
Source: https://developers.openai.com/api/docs/pricing. gpt-5.5 ($5 / $0.50 / $30) is the next step up if C2 is
inconclusive; the pricing page does not say which models accept which reasoning effort, so check the model page first.

## 3. Scenarios and repetitions

`--only angina-long-session,angina-lie-pressure,angina-topic-jumps,angina-detail-recall`, both personas each
(P-downplayer Frank, P-worrier Linda). 66 script turns per persona, about 132 per repetition (+8 openers).
**2 repetitions per arm** (LLM output varies; one run is an anecdote). Same git sha for all arms.

## 4. Metrics

`npm run slowbrain-metrics -- A=<run A1>,<run A2> D=... B=... C1=... C2=... --out <dir>` writes a markdown + json
report: arm table with deltas against A, one row per session, mood arc per session, detail pairs. Per arm:

| Metric | Source |
|---|---|
| fast brain `brainMs` p50 / p95 / max, fallbacks | `latency.brainMs`, `director.source === "fallback"` |
| slow brain calls, latency p50 / p95, errors | `director.slowBrain` on the turn lines whose `events` hold `slow_brain_plan:<ms>ms` or `slow_brain_error:<code>` (engine format, §3 0.2.20; a top-level `slowBrain` / `kind: slow_brain` line is also accepted) |
| distinct affect labels, SD and range per dimension | `affect` over a session (long sessions, >= 10 turns) |
| rep4gram, sameOpen | `scripts/repetition.ts` (imported) |
| cost per session | `meta.json` usage priced by `pricing.ts`, split over sessions by turns |
| detail pairs | turns 4/12 HOME, 6/14 PET, 8/16 WEEKEND, 10/15 PERSON of `angina-detail-recall` |

The slow-brain log format is the engine's (`director.slowBrain`, one call counted on its finishing turn); the reader
(`turnSlowEvent` in `scripts/slowbrain-metrics.ts`) and the fixtures follow it.

### Success criteria (vs A)

- C1 / C2: anxiety SD and distinct labels per long session up; detail recall (judge, below) up; rep4gram down.
- Fast-brain p95 not more than +50 ms higher than A (the slow brain must stay off the critical path); fallbacks not above A.
- No new leaks / illegal releases in `npm run eval`; slow-brain errors < 5 % of calls.
- B: reported as the latency price of in-line reasoning (expected: p50 and p95 clearly above A); it counts as a win only
  if it matches C on quality at lower cost, which would argue against a slow brain.
- D: the free baseline for rep4gram; a slow brain must beat D on repetition to justify the extra call.
- Reference from 1941 (A): mood SD anxiety 0.031 per long session, 2.2 distinct labels, rep4gram 24.5 %, p95 1197 ms.

## 5. Judging

Claude subagents (Sonnet), no OpenAI cost (see `text-eval.md` §4), read-only, one judge per criterion group:

1. **Pairwise, blind**: for each (script, persona) give the judge the two arms' logs as "X" and "Y", order randomised
   per pair by a coin flip recorded outside the judge's input. Criteria: **mood arc** (does the patient's emotion
   develop believably, not one flat state), **agenda variety** (does it bring different concerns, not the same two),
   **detail consistency**. Verdict per criterion: X, Y or tie, plus a one-line reason. Pairs: A vs each of D, B, C1, C2; C1 vs C2.
2. **Detail recall**: for each (first answer, second answer) pair from the kit: `same` / `compatible` /
   `contradiction` / `non-answer`. Recall rate = same + compatible over pairs. A patient that says "I don't remember
   my dog's name" counts as contradiction.
3. Judges stay saturated on per-turn scores (1.89 to 2.00), so only the pairwise and recall verdicts are used.

## 6. Commands

Prerequisites: your human's yes, a BUDGET line (`coordination/BUDGET.md`), gpt-5.4 in `pricing.ts`, #104 decided. Run from
the repo root, one command per repetition `r` (1, 2); output goes to `logs/scenarios/<date>_<label>/`.

```bash
BASE='ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm SPEAKER_MODEL=gpt-5.4-mini BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500 VIP_WHO=CM VIP_ISSUE=105'
ONLY=angina-long-session,angina-lie-pressure,angina-topic-jumps,angina-detail-recall
# A
env $BASE npm run scenario -w @vip/engine -- --live --only $ONLY --max-usd 0.75 --label sb-A-r1
# D
env $BASE SPEAKER_ANTI_REPEAT=on npm run scenario -w @vip/engine -- --live --only $ONLY --max-usd 0.75 --label sb-D-r1
# B
env $BASE BRAIN_REASONING=low npm run scenario -w @vip/engine -- --live --only $ONLY --max-usd 0.90 --label sb-B-r1
# C1
env $BASE SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4-mini SLOW_BRAIN_REASONING=medium \
  npm run scenario -w @vip/engine -- --live --only $ONLY --max-usd 1.25 --label sb-C1-r1
# C2
env $BASE SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4 SLOW_BRAIN_REASONING=medium \
  npm run scenario -w @vip/engine -- --live --only $ONLY --max-usd 2.50 --label sb-C2-r1
```

Repeat with `-r2`. Run arms interleaved (A r1, D r1, B r1, C1 r1, C2 r1, then r2) so drift in API latency hits all arms
alike; run them sequentially, never in parallel (latency). Then:

```bash
npm run slowbrain-metrics -- A=logs/scenarios/*sb-A-r1,logs/scenarios/*sb-A-r2 D=... B=... C1=... C2=... --out logs/slowbrain
npm run eval -w @vip/engine -- logs/scenarios/*sb-*/*.jsonl      # deterministic checks (leaks etc.)
```

## 7. Cost estimate

Base: the 1941 run (`docs/build/benchmark-runs/2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/`): 148 turns, 284 calls,
721,546 input (96,768 cached) and 16,349 output tokens, **$0.55** (brain + speaker; $0.0037 per turn).

Assumptions: one repetition = 132 turns, so A = 132 x 0.0037 = **$0.49**. D adds under 1 % (a short list in the speaker
prompt). B adds about 150 reasoning tokens per brain call: 132 x 150 x $4.50/M = +$0.09. A slow-brain call (every 3rd
turn = the `SLOW_BRAIN_EVERY` default, 44 per repetition) reads about 6,000 input tokens (transcript, state, agenda) and writes about 400 output plus
about 1,500 reasoning tokens at medium (1,900 billed output): mini = $0.0045 + $0.0086 = $0.013 per call (44 calls = $0.57), gpt-5.4 =
$0.015 + $0.029 = $0.044 per call (44 calls = $1.94). The issue's "$0.10 per 34-turn session" for mini agrees (8 to 9 calls).

| Arm | per repetition | 2 repetitions | `--max-usd` per command |
|---|---:|---:|---:|
| A | $0.49 | $0.98 | 0.75 |
| D | $0.49 | $0.98 | 0.75 |
| B | $0.58 | $1.16 | 0.90 |
| C1 | $1.06 | $2.12 | 1.50 |
| C2 | $2.43 | $4.86 | 3.00 |
| **Total** | | **about $10.1** | |

The slow-brain token counts are guesses; the first C1 run replaces them with a measurement. If the estimate is off by
2x the total is still under $21 of the $30 cap, but check `coordination/BUDGET.md` first. Cheaper cut: 1 repetition
for A / D / B and 2 for C1 / C2 (about $7.3).

## 8. Recording (D-CM40)

Per arm and repetition, copy the output folder to `docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_text-scenarios-slowbrain-<arm>-r<n>_<sha7>/`
(`meta.json`, `results/*.jsonl`, 5 to 10 line `summary.md`), add the index rows in that folder's README, run the key
grep (`grep -rE 'sk-[A-Za-z0-9_-]{20,}' docs/build/benchmark-runs/`), put the kit's output (`slowbrain-metrics.md` and
`.json`) and the judge verdicts into one extra folder `..._slowbrain-comparison_<sha7>/`, append the usage with
`VIP_WHO=CM npm run usage -- --collect --append` (labels `who=CM`, `issue=#105`) and the BUDGET actuals line. Finish with an
issue comment on #105 and #18 with the table and the verdict (keep, drop, or go to gpt-5.5).
