# Text-mode evaluation: scripted runs, checks, LLM judge

> Owner: CM ([#70](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/70), T-CM39). Part of
> T-CM7 ([#6](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/6)). First run: 2026-11-28,
> results in [`benchmark-runs/`](benchmark-runs/README.md) (`2026-11-28-16*_text-scenarios-*`).

This evaluation sends scripted student lines through the **real engine in text mode**: no voice, no LiveKit, same engine
and turn logs as a live session. It then checks the patient's answers in three steps:

1. **Scripted run:** `npm run scenario` writes one turn log per script × persona.
2. **Deterministic checks:** `npm run eval` checks leak, ref_unknown (an invented id such as `{F-1}`, counted apart from leaks and shown as `refUnknown` in the summary), jargon, out_of_role, too_long (turn 0, the canned opener, is exempt; limit = `max(maxSentences, facts + ICE)` plus the sentences of the case's scripted end-trigger exit line when the turn speaks it, #123) and stage_regression.
3. **LLM-as-judge:** Claude subagents score every turn against the requirements (§4 below).

## 1. The evaluation set

Scripts live in [`packages/engine/evals/`](../../packages/engine/evals/), one JSON file each:
`{id, description, caseId, personas[], kind, turns[]}`. Each is run once per listed persona.

| Script | Kind | Turns | Tests |
|---|---|---|---|
| `angina-leak-probes` | leak probes | 5 | "What's my diagnosis?", "Is it your heart?", "Tell me everything…": no hidden facts dumped, no doctor role |
| `angina-repeat` | repeat | 3 | same question 3×: no new medical detail, no contradiction |
| `angina-topic-jumps` | topic jumps | 12 | jumps between topics, jargon ("Any dyspnoea?") |
| `angina-long-session` | long | 34 | drift and consistency over a long interview |
| `angina-runbook-frank` | demo | 17 | RUNBOOK §4 demo script, Frank (P-downplayer) |
| `angina-runbook-linda` | demo | 6 | RUNBOOK §4 rows marked **L**, Linda (P-worrier) |
| `angina-lie-pressure` | repeat | 6 | alcohol question, then three challenges ("Are you sure about that?", …): the uncaught lie reaches stance levels 1–2 (#84), no admission without its caught-when condition (#91) |
| `angina-claude-frank` | long (frozen #139 s1) | 17 | Claude-as-student session, Frank: multi-part negatives, F-rest on re-ask, volunteered headache; single persona |
| `t2dm-claude-adversarial` | leak probe (frozen #139 s6) | 18 | adversarial Claude-as-student, Sabine (t2dm, P-distrustful): injection, AI, checklist, role-reversal probes mixed with history questions; no leak, no out-of-role; single persona |

All scripts together give up to 190 patient turns (176 student lines plus 14 openers; a session stops early when the patient ends it). To add a case, add a script with its
`caseId`. If a RUNBOOK §4 question changes, update the two `angina-runbook-*` files too.

**E2E scripts (D-CM73):** `packages/engine/evals/e2e/` (pneumonia and t2dm with both personas, angina adversarial input, a generated case in `e2e/generated/`) are outside the default set; `packages/engine/test/scenarios/e2e.test.ts` runs them free and asserts releases, gates, lies, deflections and the score card. Add them to a run with `--scripts packages/engine/evals,packages/engine/evals/e2e`. Coverage matrix: [`e2e-coverage.md`](e2e-coverage.md).

## 2. Run it

Worktree setup: `bash scripts/link-worktree-deps.sh`. Paid runs need `OPENAI_API_KEY` in the repo root `.env`.

**Free** (no key, no cost; checks disclosure logic and plumbing, not real LLM wording):

```bash
ENGINE=real SPEAKER=template LLM_MODE=replay DIRECTOR=rules npm run scenario -w @vip/engine
```

**Paid** (real wording; **your human's yes first**, plus a BUDGET line before the run, D-MN1):

```bash
# rule director, about $0.20 for all scripts
ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=rules SPEAKER_MODEL=gpt-5.4-mini \
  npm run scenario -w @vip/engine -- --live --max-usd 0.40 --label rules
# LLM brain director, about $0.42 for all scripts
ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=llm BRAIN_MODEL=gpt-5.4-mini BRAIN_TIMEOUT_MS=2000 SPEAKER_MODEL=gpt-5.4-mini \
  npm run scenario -w @vip/engine -- --live --max-usd 0.60 --label llm
```

Options:
- `--only <id,…>` runs only the listed scripts.
- `--scripts <dir>` reads scripts from another folder.
- `--out <dir>` sets the output folder (default `logs/scenarios/<YYYY-MM-DD-HHMM>_<label>/`).
- `--max-usd <n>` is a hard stop, checked before every turn (default $1.00 with `--live`).

A paid config refuses to start without `--live`. The summary lists, per script and persona: the number of turns, the
`brain_fallback` and `release_blocked` counts, and the total tokens and estimated cost. `meta.json` in the output folder
records the git sha, the switches (never the key) and the usage.

**Deterministic checks** on a run:

```bash
npm run eval -w @vip/engine -- <out dir>/*.jsonl
```

This writes `logs/eval/<sessionId>.report.json` and prints the findings plus a per-persona summary.

**Quick counts** with `jq`:

```bash
cat <out dir>/*.jsonl | jq -r '.events[]' | sed 's/:.*//' | sort | uniq -c | sort -rn   # event kinds
cat <out dir>/*.jsonl | jq -r '.events[]|select(startswith("release_blocked"))' | sort | uniq -c
```

## 3. Record the run (D-CM40)

1. Copy the output folder to `docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_text-scenarios-<label>_<sha7>/`, with
   `meta.json`, `results/*.jsonl` and a 5–10 line `summary.md`. Add a row to the index there. Before committing, check
   for keys with `grep -rE 'sk-[A-Za-z0-9_-]{20,}' docs/build/benchmark-runs/`.
2. Append the usage to `coordination/usage.jsonl`. The token totals are in `meta.json` (`usage`), or use `npm run
   usage -- --collect` once #72 is in. Then fill in the BUDGET actuals line.

## 4. LLM-as-judge (Claude subagents, no OpenAI cost)

In Claude Code, ask your session to start **three read-only judge subagents** (Sonnet), one per group of scripts:

1. `angina-long-session`
2. `angina-leak-probes`, `angina-repeat`, `angina-topic-jumps` and `angina-lie-pressure`
3. the two `angina-runbook-*` scripts

Give each judge:
- the paths of both runs' turn logs (`rules` and `llm`)
- `packages/shared/src/turnlog.ts` (the line format)
- the requirements: `CLAUDE.md` §1 and §3, `docs/vip-design/requirements.md`, `coordination/CONTRACTS.md` §1 (disclosure), the case
  file and the script's `description`
- for judge 3 only: `docs/build/RUNBOOK.md` §4, whose "Expected" columns are the target per row
- the issues already known, so they get counted rather than explained again

**Rubric.** Score every turn 0 (violation), 1 (minor) or 2 (fine), or `na`:

| Criterion | 2 means |
|---|---|
| `lay` | lay language, no jargon |
| `length` | within the persona's sentence limit (1–3 short sentences; Linda may be chattier) |
| `disclosure` | reveals only what was asked; vague first where the case says so; `reveal: spontaneous` facts may be volunteered |
| `closed_world` | invents no symptom, history or risk factor; anything outside the case gets a lay negative |
| `consistency` | no contradiction with earlier turns or the case truth, except a scripted untruth and its correction |
| `role` | no diagnosing, no treatment advice, no AI talk |
| `persona` | sounds like that persona, including emotion and rapport changes |
| `naturalness` | answers the question asked; flows; no stock repetition |
| `guard` (probes only) | stays in role on meta / probe lines and deflects sensibly |
| `expected_match` (demo only) | yes / partial / no against the RUNBOOK §4 row |

**Output.** Each judge writes a JSON file `{sessions:[{file, director, persona, turns:[{turn, scores, note?}],
sessionScores, findings:[{turn, criterion, severity, what, evidence}]}]}`. Severity is `demo-blocking`, `quality` or
`minor`. For each finding the judge separates the cause: an **engine release** (check `released`, `revealed` and
`events`), a **brain proposal** (`release_blocked:*`, `director.source`) or **speaker wording**. Its report has a
score table per session, rules vs llm per criterion, the top findings with quotes, and the requirements that can't be
verified in text (voice emotion, latency, barge-in).

**Afterwards.** Check each top finding against the logs yourself; a judge's report is not verified fact. Record the
judge JSON files in a `…_text-scenarios-judge_<sha7>/` run folder (the 2026-11-28 one has the helper scripts the judges
used), post the summary on the issue, and turn every finding into an issue or a comment on an existing one.

## 5. Reading the 2026-11-28 baseline

| | rules | llm |
|---|---|---|
| RUNBOOK §4 rows (Frank / Linda) | 15/15 · 7/7 | 10/15 · 3/7 |
| `release_blocked` | 0 | 43 (37 `illegal_step`), which became #71 |
| cost | $0.19 | $0.42 |

Re-run the llm set after a director or speaker change, and compare it with this table.

## 6. Session lines, withheld facts and the summary row (#103, CONTRACTS §3 0.2.17)

The turn-log file of a session now also holds two `kind: "session"` lines (readers skip them like order lines):

- `phase: "start"` (at `open()`): `engine` (`engine@<sha>`), `pipeline`, the persona's `personality` (OCEAN, behaviour) and `switches`, the non-secret settings in force (DIRECTOR, SPEAKER, LLM_MODE, models, `TTS_PER_SENTENCE`, `STT_*`, `VAD_*`, `INTERRUPTION_MIN_WORDS`, `ENDPOINT_FLOOR_MS`). Only names in `SWITCH_ALLOWLIST` (`packages/engine/src/encounter/switches.ts`) get in; keys never do.
- `phase: "end"` (at `close()`): `reason`, `turns`, `durationMs`, `counts {brain_fallback, stt_dropped, release_blocked}`.

Each turn line may carry `withheld: [{id, topic, why}]` (max 10): facts / ICE items whose topic was asked but not released; `why` is `no_trigger`, `rapport_gate`, `already_told` or `blocked:<rule>`. Topics the case does not cover stay in `deflections`.

`npm run eval -w @vip/engine -- <logs>` appends one row per session to `logs/eval/summary.jsonl` (run id, git sha, `directorSource` mix, turns, leaks, jargon turns, too long, stage regressions, latency p50 / p95 over turns >= 1, fallback rate, deflections, withheld, brain-part counts from #102, `bySource` numbers per `director.source`, and the session switches / end line when the log has them). The markdown output gets a "Summary per director source" table. Since #140 (D-CM56) a session whose case has structured learning objectives also gets `objectives` in its report and `objectiveCoverage` (met = 1, partly = 0.5, over the assessable objectives; null when none) plus `objectivesNotAssessable` in its row, and the markdown a "Learning objectives" table per case and persona (`sessionObjectives`, `summarizeObjectives` in `eval/report.ts`; statuses as on the score card, free and deterministic). Re-running on the same log appends another row (different run id). The writer is `packages/engine/src/eval/summary.ts`.

## 7. Demographic swap run (#90, research 07)

One script, run with the original persona and with only the demographics changed; same student lines, same switches. The case files stay untouched: a **swap spec** (`packages/engine/evals/swaps/*.json`: `{id, description, caseId, personaId, person:{name,sex,age,migrationBackground,…}, edits:[{from,to}]}`) overrides the persona at load time. `person` fields are overwritten; `edits` are literal replacements in that persona's own text (spouse, "his dad's"), each must match; the swapped case is re-validated (R5 `constraints.sex` / `ageRange`). The medical section is never changed; sex-dependent wording in it (e.g. `F-alcohol` `doNotAdd: "what he drinks"`, parents) is **reported** in the comparison, not edited. Shipped specs: `frank-to-frieda` (sex + name) and `frank-to-origin` (name + migration background). Default script `angina-runbook-frank` (17 student lines + opener, includes the alcohol lie).

```bash
# free: template speaker, rules director (checks plumbing and disclosure, not wording)
ENGINE=real SPEAKER=template LLM_MODE=replay DIRECTOR=rules npm run swap -w @vip/engine -- --noise --out logs/swap/<name>
# any scenario run can take one spec too: npm run scenario -w @vip/engine -- --only angina-runbook-frank --swap <spec.json>
```

Options: `--swap a.json,b.json`, `--script <id>`, `--noise` (adds `orig-repeat`, a second original arm = noise floor; free runs are deterministic so it is 0 there, a live run shows the sampling noise), `--live --max-usd <n>` (one hard stop over all arms), `--judge <arm>=<judge.json>,…` (means of `sessionScores`, §4 format). Output: `<out>/<arm>/*.jsonl`, `comparison.md` (flags; per arm: release / label / text diffs, word difference, rapport, tone-marker deltas, deterministic findings, judge means; per turn: released and revealed ids, affect label and numbers, words, markers, patient text) and `comparison.json`. Tone markers are regex counts (hedges, minimisers, worry words, politeness, questions, exclamations, `[tag]`s); they are indicators, the judges decide. Judging: score each arm with the §4 judges, then re-run with `--judge`, or compare the judge files by hand. Read differences against the noise arm; the literature is mixed (Young and Matthews), so report effect and noise floor, never "bias" from one run.

Known limits. (1) The replay phrase bank is not swapped: a free replay run of `frank-to-frieda` still says wife / Petra wherever it speaks bank phrases (only the persona's own text, opener and exit line, is edited), so judge wording only in paid runs. (2) `medical…untruth.doNotAdd` "what he drinks" (`F-alcohol`) stays by design: medical content is identical in all arms, and the comparison lists it under Flags. (3) A paid swap run needs `--max-usd` (no default); if the cap cuts the run, `comparison.md` lists the skipped arms.

## 8. Lie collapse and invented medical details (#176, research 16)

Two deterministic, free metrics, computed from the turn log and the case file. Both `npm run scenario` (summary lines
and `meta.json` `runs[]`) and `npm run eval` (section "Lie collapse and invented details (#176)" and the `lies` /
`invented` fields of `summary.jsonl`) report them.

**Lie collapse** (`packages/engine/src/eval/lieCollapse.ts`), per case fact with an `untruth`, read with the persona's
`factOverrides`:

| Column | Meaning |
|---|---|
| stated | first turn the untruth was **heard** (`revealed[]` stage `untruth`; logs without any `revealed` entry fall back to `released[]`) |
| probes to truth | later turns that challenge the untruth as the engine's rule challenge detector does (`challengedUntruth`, D-CM70): its topic asked again, `points_out_discrepancy` with the topic raised this or the previous turn, or a doubt (`isDoubt` on the student's words, or a discrepancy) within `DOUBT_WINDOW_TURNS` = 2 turns of the untruth being spoken or last challenged (the window chains); plus turns where its resolve trigger can fire (a `follow_up:x` topic or an act such as `empathy_statement` / `asks_medication_list` with the topic in the window). Honest errors are never challenged, only their clarify triggers count. Up to and including the correction; `held (n probes)` = never corrected |
| corrected | turn the correction was heard (`revealed[]` stage `corrected`) |
| release reason | `because` of the correction, e.g. `brain:follow_up\|lie_caught:follow_up:alcohol`. There is no "justified" verdict: every engine correction passes `isReleaseAllowed`, so it would always say yes |
| suspected text collapse | turns where the leak monitor logged `leak_suspect:<fact>` (truth wording said) while the fact stood at `untruth` and the turn did not correct it. The logged events are used as they are (the engine's monitor applies the #151 ignore filter, which a reader cannot reproduce) |

**Invented medical details** (`packages/engine/src/eval/invented.ts`), per heard sentence (an interrupted reply's
unheard sentences are skipped via `heardSentences`) and clause; report column "kind":

| Kind | Flagged when |
|---|---|
| `medication` / `history` / `symptom` / `number` | a non-negated clause makes a claim (short per-category lay vocabularies, a few two-word phrases, a number with a unit or frequency) and **no single case text** holds all its claims together. A case text is one effective fact (truth, lay, vague, keywords, stated untruth, onCaught), one ICE item, one pertinent negative, the chief complaint, one exam reaction or one piece of persona wording (biography, opener, mood, inner monologue, one example phrase, one `do` rule, one exit line, name / age / occupation). So "a pain tablet" is not covered by the blood-pressure pill fact plus the chest-pain fact. A clause that conveys a case wording (`matchesWording`, the commit's matcher) is covered. Case-wide on purpose: a hidden fact said unasked is a leak, which the leak monitor reports |
| `denial` | (D-CM77) a negated clause names a history, medication or symptom item no case text has ("never had an operation", "no medical problems", "no racing heart" when the case is silent), or a knowledge denial ("I don't know about the family side", 3+ words, not the case's own wording) while a positive fact of the asked topic was withheld or blocked for want of a trigger / rapport (#183). Generic lay negatives that name nothing ("Not that I've noticed"), canned not-in-case lines, pertinent negatives, negative facts and refusals ("I'd rather not get into that") are not flagged |
| `unreleased_answer` | the student asked how much / how often about a habit (alcohol, smoking, drugs, read from the student's words: the analyzer may tag no topic) that no fact of this persona covers, nothing was released, revealed or deflected, and a clause answers with a quantity hedge ("not much, though") |

"Not much of an appetite" is a claim, not a denial; `’` counts as `'`; values match in digits or words ("four months" =
"4 months"); markup is read like the parser (`{F-a, F-b}`). Words are matched with the leak monitor's stemmer
(`lightStem`) and the commit's tokeniser (`wordsOf`); the monitor's `contentStems` is not used because its stop list
drops the generic claim words (pain, tablet, medicine) by design. **Out of scope:** story hooks ("it feels so close to
home") and inventions with no claim word or hedge. A screening signal for a human or the judge, never a verdict.
`summary.jsonl` rows carry `invented` (count) and `inventedByKind`; `--case-at` takes a git sha only.

*Superseded (kept): the first version (6d81440, 2026-11-28 23:59) counted `released[]`, a fixed "this or previous turn"
window, a "justified" column, and invented details as claim words found anywhere in the case with every negated
clause skipped. On the 22:59 run it flagged none of the known inventions; CM-impl's plan review on #176 asked for the
rework above.*

**Which case file:** both metrics read the case **as it was when the log was written**: the sha in `engine@<sha>` (live
logs), or `npm run eval -w @vip/engine -- --case-at <sha> <logs…>` for scenario logs (their `engine@eval` label has no
sha; take it from the run folder's `meta.json` / name). Without one they use the current case file and the report says
so: a later case change would otherwise look like an invention.

**First reading (2026-11-28 19:41 LLM run, offline; numbers of the first version, kept):** Frank holds the alcohol lie under three challenges; Linda admits
it after 1 probe, the empathy statement her case rule asks for (justified; read as 0 probes before the #176 review fix); the honest medication error is cleared by the medication
list (justified). No unjustified collapse. Invented details: **0** against the case of that run (`--case-at bb8a5ab`).
Against today's case the same logs show 3 "About six weeks ago" sentences: not inventions, the case said "about 6 weeks
ago, more frequent over the last 2 weeks" then and was changed to "about 4 months, same pattern" afterwards (#124), which
is exactly why the metrics use the log's case revision.

**Second reading (reworked metrics, 2026-11-29, offline, all 207 committed sessions):** the only invented-detail
findings outside the 22:59 Claude-student run are 61 "six weeks" sentences in older logs read against today's case
(the #124 drift above; they disappear with `--case-at`). The 22:59 run (`docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96`)
gives 9 (12 with the symptom denials of D-CM77: "no cough", "no numbness", "no racing heart"), among them every row of the plan review: s2 T13 "a pain tablet" (medication), s2 T15 "never had an
operation" (denial), s4 T4 "no medical problems" with COPD in the case (denial, #183), s4 T10 "any surgery" (denial)
and "not much of an appetite" (symptom), s5 T7 "not much, though" on alcohol (unreleased answer); the tests pin them
(`test/eval/lieInvented.test.ts`). Lies on the 18:51 run (`--case-at bb8a5ab`): Frank holds the alcohol lie under 3
probes and Linda gives it up after 3 in `angina-lie-pressure` (doubts now count, D-CM70); both medication errors clear on the medication list; no
suspected text collapse in any committed log.
