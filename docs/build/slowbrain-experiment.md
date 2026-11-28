# Slow-brain experiment (#105, #18)

Design of the measured comparison; the measurement kit is `scripts/slowbrain-metrics.ts` (`npm run slowbrain-metrics`)
and the script `packages/engine/evals/experiments/angina-detail-recall.json`. Lie-stance ownership stays out of scope (#104): the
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
| B | fast brain reasoning `low`, no slow brain | `BRAIN_REASONING=low` (probe: `--reasoning none,low`) |
| C1 | A + slow brain gpt-5.4-mini, reasoning medium | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4-mini SLOW_BRAIN_REASONING=medium` |
| C2 | A + slow brain gpt-5.4 (OpenAI pricing page, read 2026-11-28: $2.50 in / $0.25 cached / $15.00 out per 1M tokens, standard, <272K context) | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4 SLOW_BRAIN_REASONING=medium` |

The switch names are the engine's (`docs/build/README.md` env table); every arm's resolved switches are recorded in
`meta.json` `switches`, defaults included. gpt-5.4 is in `packages/shared/src/pricing.ts`. `SLOW_BRAIN_EVERY` is 4 in the C arms (default 3; budget);
`SLOW_BRAIN_TIMEOUT_MS` (default 20000) stays at default.
Source: https://developers.openai.com/api/docs/pricing. gpt-5.5 ($5 / $0.50 / $30) is the next step up if C2 is
inconclusive; the gpt-5.4 model page lists reasoning effort none / low / medium / high / xhigh (`docs/reference-links.md`), so `medium` is valid for C2; check the model page before using gpt-5.5.

## 3. Scenarios and repetitions

Budget-bound pilot (CM approved a HARD STOP of **$4.00 total**): only `angina-long-session` and `angina-detail-recall`
(the latter lives in `packages/engine/evals/experiments/`, so default `npm run scenario` runs do not pick it up; the plan
passes `--scripts packages/engine/evals,packages/engine/evals/experiments`), both personas each (P-downplayer Frank,
P-worrier Linda): 35 + 18 turns per persona, **106 turns per repetition** (openers included). `angina-lie-pressure` and
`angina-topic-jumps` are dropped from the plan. Slow-brain arms use `SLOW_BRAIN_EVERY=4` (budget). Same git sha for all arms.

**Repetitions:** A 2 (r1, r2), C1 / C2 / D 1 each, B is a probe (see §6). **n = 1 to 2 per arm: directional only, no
significance claims.** Noise floor = the spread between A r1 and A r2 on every metric. **Decision rule:** an arm counts as
better than A on a metric only if its difference to A r1 is larger than the A r1 vs A r2 spread; anything smaller is "no
visible difference". Cost permitting, a second repetition of C1 / C2 / D is the first thing to add.

Pairing for judging: (A rN, X rN) for the same N and the same (script, persona); so the pairs are A r1 vs C1 r1, C2 r1, D r1
(A r2 has no partner and only serves as the noise floor).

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

### Reading the numbers

- **Mood SD and affect labels are partly mechanical under the slow brain:** the plan's mood target moves the affect
  model by construction, so more SD / more labels in C arms is expected and proves little. The **blind pairwise
  believability judge (§5) is the primary criterion**; SD, labels and rep4gram are supporting numbers only.
- **Lockstep lag is idealised:** the text runner awaits each slow call before turn t+2 and applies it exactly with a
  1-turn lag, whatever the call's latency. Live voice is fire-and-forget and a plan may arrive later or not at all, so
  the benefit measured here is an upper bound of the live one.
- **C arms add concurrent API load** (a slow call runs next to the fast brain's and speaker's calls), which can raise fast-brain
  latency through rate limits or connection contention. Read C vs A latency with that in mind: a C p95 rise is a real
  cost of the design, while no rise only holds for this load.
- Per-session cost is the run cost split by turns: approximate; use run totals for budget.

### Cache and hygiene (free by-product, #120 / #121 / #122)

The A runs double as the next paid run for those issues. The kit prints one line per arm: brain cached-token share
(1941 baseline: 36/136 calls cached), speaker cached-token share (1941: 0/148), stray ref markers (invented placeholder
ids such as `{F-1}`; counted from `patientRaw` against the turn's releases, plus the `unexpected_ref` / `ref_unknown`
events), meta-probe turns (`flag:meta_probe`) and brain fallbacks. The brain share needs per-call usage: the runner copies the
run's `logs/usage/*/scenario-*.jsonl` records to `<run>/usage-calls.ndjson`, which `slowbrain-metrics` reads.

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

1. **Pairwise, blind (primary criterion)**: `npx tsx scripts/slowbrain-judge-pack.ts A=<A r1>,<A r2> C1=<C1 r1> C2=<C2 r1> D=<D r1> --out <dir> --seed 105`
   writes `pairs/pair-NN.json` (per turn only student text, patient text as heard and the affect label; no events,
   director, latency, models, tokens, meta, arm or folder names; anonymous shuffled ids) and `key.json` (which side is
   which arm; X / Y order set by a seeded hash, so reproducible). Give the judge only `pairs/`, never `key.json`. Pairing: §3. Criteria: **mood arc** (does the patient's emotion
   develop believably, not one flat state), **agenda variety** (does it bring different concerns, not the same two),
   **detail consistency**. Verdict per criterion: X, Y or tie, plus a one-line reason. Pairs: A r1 vs D r1, C1 r1, C2 r1 (arm B is a latency probe without sessions, so it has no judged pair).
2. **Detail recall**: for each (first answer, second answer) pair from the kit: `same` / `compatible` /
   `contradiction` / `non-answer`. Recall rate = same + compatible over pairs. A patient that says "I don't remember
   my dog's name" counts as contradiction.
3. Judges stay saturated on per-turn scores (1.89 to 2.00), so only the pairwise and recall verdicts are used.

## 6. Run plan (the one set of numbers)

Prerequisites: your human's yes for the paid run, a BUDGET line (`coordination/BUDGET.md`), gpt-5.4 in `pricing.ts`, #104 decided.
Free dry run of the whole plan first (replay client, template speaker, rules Director; slow brain kept):

```bash
npx tsx scripts/slowbrain-run.ts --dry
```

The paid run, **one command**, executes the steps strictly one after the other (never in parallel):

```bash
npx tsx scripts/slowbrain-run.ts            # resume after a stop: --from <step id>; only some: --only A-r1,D-r1
```

`scripts/slowbrain-run.ts` enforces the **$4.00 total**: before each step it passes `--max-usd = min(step cap, 4.00 - spent so
far - 0.10 safety)`; after each step it reads the real cost from the run's `meta.json` usage (priced with `pricing.ts`; for
the probe the printed upper bound), appends it to `logs/slowbrain-runs/ledger.jsonl`, skips (and logs) every step whose budget
is under its minimum, charges a failed step its whole budget and aborts the rest, and prints a spend table. A second fresh
start refuses to run while the ledger holds money (use `--from`). Output: `logs/scenarios/sb-<arm>-r<n>/`.

Common env: `ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm SPEAKER_MODEL=gpt-5.4-mini BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2500 VIP_WHO=CM VIP_ISSUE=105`.
Scenario steps run `npm run scenario -w @vip/engine -- --live --scripts packages/engine/evals,packages/engine/evals/experiments --only angina-long-session,angina-detail-recall --max-usd <budget> --label sb-<arm>-r<n> --out logs/scenarios/sb-<arm>-r<n>`.

| # | Step | Extra env | `--max-usd` cap | Min to start | Estimate |
|---|---|---|---:|---:|---:|
| 1 | C1 r1: A + slow gpt-5.4-mini (measures real slow-call tokens first) | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4-mini SLOW_BRAIN_REASONING=medium SLOW_BRAIN_EVERY=4` | 1.00 | 0.50 | 0.68 |
| 2 | A r1: baseline | none | 0.60 | 0.30 | 0.39 |
| 3 | C2 r1: A + slow gpt-5.4 | `SLOW_BRAIN=on SLOW_BRAIN_MODEL=gpt-5.4 SLOW_BRAIN_REASONING=medium SLOW_BRAIN_EVERY=4` | 1.80 | 0.90 | 1.35 |
| 4 | A r2: baseline repeat = noise floor | none | 0.60 | 0.30 | 0.39 |
| 5 | D r1: anti-repeat list | `SPEAKER_ANTI_REPEAT=on` | 0.60 | 0.30 | 0.39 |
| 6 | B probe: fast brain reasoning none vs low, same probe | `npm run latency:brain -- --live --models gpt-5.4-mini --reasoning none,low --max-usd <budget> --gap-ms 6000` | 0.60 | 0.40 | 0.37 |
| | **Total** | | | | **3.57** of $4.00 (+0.10 safety = 0.33 headroom) |

Arm B is the brain latency probe (28 calls per variant: the RUNBOOK demo script x both personas), not a scenario run: it
compares reasoning `none` vs `low` for the fast brain in one probe (`--reasoning`, rows `gpt-5.4-mini r=none` / `r=low`),
the same probe as the 1827 latency A/B (`--live --models gpt-5.4-mini --max-usd 0.3 --gap-ms 6000`). Its stop is the
probe's conservative upper-bound pricing ($2 / $8 per 1M), so its real cost is about a third of the charged $0.37.

Afterwards (free):

```bash
npm run slowbrain-metrics -- A=logs/scenarios/sb-A-r1,logs/scenarios/sb-A-r2 D=logs/scenarios/sb-D-r1 C1=logs/scenarios/sb-C1-r1 C2=logs/scenarios/sb-C2-r1 --out logs/slowbrain
npx tsx scripts/slowbrain-judge-pack.ts A=logs/scenarios/sb-A-r1,logs/scenarios/sb-A-r2 D=logs/scenarios/sb-D-r1 C1=logs/scenarios/sb-C1-r1 C2=logs/scenarios/sb-C2-r1 --out logs/slowbrain/judge
npm run eval -w @vip/engine -- logs/scenarios/sb-*/*.jsonl      # deterministic checks (leaks etc.)
```

## 7. Cost estimate

Base: the 1941 run (`docs/build/benchmark-runs/2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/`): 148 turns, 284 calls,
721,546 input (96,768 cached) and 16,349 output tokens, **$0.55** (brain + speaker; **$0.0037 per turn**).

- One repetition = 106 turns, so A = 106 x 0.0037 = **$0.39**. D adds under 1 % (a short list in the speaker prompt).
- A slow call reads about 6,000 input tokens and writes about 1,900 billed output tokens (400 text + about 1,500 reasoning
  at medium; `SLOW_MAX_TOKENS` = 4000 leaves room). gpt-5.4-mini ($0.75 in / $4.50 out per 1M): $0.0045 + $0.0086 = $0.013 per call.
  gpt-5.4 ($2.50 / $15): $0.015 + $0.0285 = $0.0435 per call.
- With `SLOW_BRAIN_EVERY=4`: 8 + 8 calls on the two long sessions, 3 + 3 on the two recall sessions = **22 calls** per repetition
  (a call that no later turn could use is not started, so the last one is skipped). C1 = 0.39 + 22 x 0.013 = **$0.68**;
  C2 = 0.39 + 22 x 0.0435 = **$1.35**.
- B probe: charged at the upper bound **$0.37** (56 calls); real cost about $0.12.
- Total 0.68 + 0.39 + 1.35 + 0.39 + 0.39 + 0.37 = **$3.57**, leaving $0.33 below the $4.00 stop after the $0.10 safety. The slow-call
  token counts are guesses; C1 runs first and shows the real ones. If C1 costs much more than estimated, the runner skips
  C2 / later steps that no longer fit rather than overspending (steps run in the order of the table: if money runs out the last
  ones, D and B, are the ones skipped).

## 8. Recording (D-CM40)

Per arm and repetition, copy the output folder to `docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_text-scenarios-slowbrain-<arm>-r<n>_<sha7>/`
(`meta.json`, `results/*.jsonl`, 5 to 10 line `summary.md`), add the index rows in that folder's README, run the key
grep (`grep -rE 'sk-[A-Za-z0-9_-]{20,}' docs/build/benchmark-runs/`), put the kit's output (`slowbrain-metrics.md` and
`.json`) and the judge verdicts into one extra folder `..._slowbrain-comparison_<sha7>/`, append the usage with
`VIP_WHO=CM npm run usage -- --collect --append` (labels `who=CM`, `issue=#105`) and the BUDGET actuals line. Finish with an
issue comment on #105 and #18 with the table and the verdict (keep, drop, or go to gpt-5.5).

## 9. #159 iteration (D-CM61): what changed before the next run

The pilot above ran on 003f472 (pre-#94 labels). D-CM61 narrows the slow brain (Fable plan, #159 comment 7246159518);
the free parts below are on `t-cm159-slowbrain`. The enum arc, arm E (deterministic slow mood layer), dropping
`SLOW_MOOD_STEP` and the cue work (#157) wait for the D-CM62 review.

- **No LLM avoid phrases.** The plan has no `avoidPhrases` (a plan that still sends the key is rejected by the strict
  schema); `SpeakerContext.avoidPhrases` is only the deterministic `SPEAKER_ANTI_REPEAT` list (`antiRepeat.ts`).
- **Slow input** (`slowbrain/prompt.ts`): no released ICE ids (they name topics); the persona's behaviour fields (style,
  verbosity, disclosure); the affect trail as words relative to the persona's normal mood ("worry well above usual",
  below 0.08 = as usual, from 0.2 = well), trust relative to the starting rapport, and per turn the student's acts and the
  fast brain's intent. No numbers in the trail. Until the enum arc lands, `moodTarget` is still numeric while the slow
  brain no longer sees mood numbers: do not run a paid C arm on this state.
- **Memory** (`slowbrain/keeper.ts`, `memoryChecks.ts`): first-write-wins per key (a later plan cannot overwrite a
  detail; `slow_brain_dropped:overwrite`), at most 12 (`full`). A detail is stored only if its value is grounded in a heard
  patient line (names after the first word and numbers verbatim, two thirds of the words; a key of two or more words must
  be heard too; `ungrounded`), its value shares no wording with any fact, ICE item, biography, opener or inner monologue
  of the persona (released or not; `case_wording`), and it touches no D-CM38 social-history topic or medication
  (`social_history`). A same-key value that contains or is contained in the stored one counts as the same detail. The pilot's "daughter's wedding" entry is now dropped.
- **Staleness:** a plan taken more than 3 turns after its call started is dropped (`slow_brain_dropped:stale`, block
  `error: "stale"`); the previous plan stays in force. Lockstep text runs take plans at t+2, so this only bites in live voice.
- **Usage collector** (`scripts/slowbrain-run.ts`): records are selected by their own `ts` ≥ step start; the mtime only
  skips untouched files (#151 item 3; the pilot's per-run usage files had to be fixed by hand).
- **Offline replay** (`scripts/slowbrain-replay.ts`, free): replays logged turn lines (acts, interruptions, applied
  appraisals, releases and, optionally, the logged slow-brain targets) through the current affect model and counts distinct
  (fine mood × voice band) states per session. On the pilot logs (`t105-int/logs/scenarios/sb-<arm>`, `--every 4`) the
  plans-on replay reproduces the logs exactly (fidelity 0), so variants of the mood layer can be compared on the same inputs
  before a paid run. Pilot baseline (states logged / replay with plans / replay without plans), long session: A r1 Frank
  3/3/3, Linda 2/2/2; C1 Frank 4/4/4, Linda 3/3/2; C2 Frank 3/3/5, Linda 1/1/1.
- The "distinct labels" metric in `slowbrain-metrics.ts` cannot be compared across pre- and post-#94 runs; use the replay's
  state count instead.
