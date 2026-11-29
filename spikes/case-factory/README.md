# case-factory spike (#128)

Offline prototype of the case factory from the design in #125 (issue 125, sections 2.3 registry, 3.3 explain,
guardrails B1-B8) and the task #128: a disease module (from a guideline) and a persona
(from a dataset row) are fused by an LLM into a case file, checked by code and by a separate LLM audit, and written to
`cases/generated/`. *(2026-11-29: superseded, kept: the server imports this spike behind `CASE_FACTORY=1` (D-MN5, D-CM54), 11 routes under `/api/case-factory/*` in `apps/server/src/caseFactory.ts`, live generation behind `CASE_FACTORY_LIVE=1` (D-CM97); generated cases are played through the `play` route, still not via `list()`. Keep-person path (D-CM93, `case-audit@5`), four disease modules and the picker UI: [`docs/case-generation/README.md`](../../docs/case-generation/README.md), [`docs/ARCHITECTURE.md` §5](../../docs/ARCHITECTURE.md).)* **Spike only:** no runtime wiring; nothing in `apps/` or the engine loads `cases/generated/` (the case
repository reads `cases/*.case.json`, not subfolders; a test covers this). Medical content is `review: "unreviewed"` /
`llm_drafted`.

## CLI

```
npm run case -- generate --disease angina-stable --row 0 --seed 7                 # replay (free)
npm run case -- explain  --disease angina-stable --row 0 --seed 7                 # why (not) possible
npm run case -- generate --disease angina-stable --row 0 --seed 7 --live --max-usd 1.5 [--max-usd-total <usd>] [--budget-ledger <file>] [--model gpt-5.4-mini] [--audit-model <m>] [--audit-reasoning medium] [--assembly assembly@2]
npm run case -- report [--dir cases/generated] [--trace] [--json]                 # batch diversity report (free, #161)
npm run case -- report --sample 20000 [--behaviour-map 1|2] [--lie-rule 1|2]      # sampler-only: names, behaviour rates, lie rate (free, no LLM)
```

`generate` and `explain` take `--behaviour-map 1|2` (default 2 since D-CM74, #163) and `--lie-rule 1|2` (default: the rule paired
with the map, 1 -> 1, 2 -> 2). A non-default map or rule changes the persona's behaviour or lie and so the binding and audit prompts:
the committed cases (made with the defaults) then replay with a miss. `--behaviour-map 1` alone reproduces the pre-#163 cases.

`explain` is free: it first runs the module/timeline constraints on the raw dataset row (no LLM) and prints them; only the
post-enrichment checks (job tenure, children, household claims) need the persona enrichment, and without a cached one it prints
"needs persona enrichment (cached? no)". `generate` also stops a rejected row before the paid enrichment.

`--row` is 0-5 (the committed dataset excerpt has 6 rows). Disease modules live in `registry/diseases/<slug>.module.json`
(+ `<slug>.assembly.json`, see below).

## Pipeline (`src/pipeline.ts`, stages swappable via `Stages`)

1. **disease**: load + zod-validate the module (part B: `disease/schema.ts`; every item cites a guideline excerpt).
2. **persona**: dataset row (demographics, never LLM-chosen, B8) + seeded OCEAN keyed on (seed, row) and behaviour derived from OCEAN
   plus seeded noise (`persona/sample.ts`, `behaviour-map@2` by default, research 10; #146, #147, #163) + first name and surname drawn in code
   (`persona/names.ts`, by sex and birth cohort) + LLM enrichment (non-medical biography/family, `persona-enrich@2`; it no longer picks the first name) with the **purity lint** (B7, EN+DE) and 2 repair rounds.
   Known deviations of `behaviour-map@1` from research 10 (found in review, #148): style base rates are skewed (neutral about 5 %, stoic 22 %,
   withdrawn 17 %, anxious 12 %); the extreme-score override is not implemented; the distrustful preset comes out concealing about 99 % of
   the time; the overanxious preset comes out mostly guarded; stoic without minimising disclosure is not under the 0.5 rapport cap.
   **`behaviour-map@2` (#163) fixes these** and is the default since D-CM74 (`DEFAULT_BEHAVIOUR_MAP`; @1 stays selectable, unchanged,
   via `--behaviour-map 1` / `RealStagesOptions.behaviourMap`). @2: normalised per-label weights
   plus fitted intercepts (`review/calibrate.ts` `fitStyleIntercepts`; neutral 30 %, every other style 11-12 %), the research 10 §4
   extreme-score override (T ≥ 70 / ≤ 30 on a strong driver forces its label with p ≥ 0.85), disclosure led by the style (distrustful
   preset 75 % guarded, overanxious 87 % open, stoic 92 % minimising), stoic under the 0.5 rapport cap. Population lie rate (20k draws,
   pinned in `test/lie.test.ts`): @1 + `lie-rule@1` 0.348; @2 + `lie-rule@1` 0.281; @2 + `lie-rule@2` (the default pair) 0.352. Names (`names@2`, #163) now have 1980, 1990 and 2000 cohorts.
3. **constraints** (part C, `constraints/`): the module's own age/sex constraints (hard / warn / weight; e.g. the hard adult minimum 18)
   plus timeline and household checks. Smoking years and hypertension onset are derived from the assembly's `exposures` parameters
   relative to the persona's age in code (smoking years = min(30, age - 16), hypertension min(5, age - 18)) and feed both the fact texts
   (`{smoking.years}` placeholders) and the checks. Household: "Paare ohne Kind(er)" + child at home fails, "no partner at home" in a
   couple household fails, living with a partner while widowed warns.
   Runs before fusion **and again after the audit**; a hard failure stops the run with an `explain` line such as
   `row 0: 58-year-old man, ... person is 58 (hard) -> rejected`.
4. **fusion** (`binding/`, `binding-draft@2`): the LLM drafts opener, mood, inner monologue, ICE (idea/concern/expectation), persona
   wording (`factOverrides`) and gates. **The lie is decided by code** (`binding/lie.ts`, `lie-rule@2` by default, #148, #163, D-CM55): yes/no and which
   lie-eligible fact (assembly `lieAllowed` + `lieTopic`) come from OCEAN A and behaviour only, never demographics, drawn from the stream
   (seed, row, "lie"); logit = intercept + 0.8·(50-A)/10 + disclosure (open -1.5, guarded +0.5, minimising +1, concealing +1.5) + style
   (distrustful +1, stoic_minimiser +0.75), p clamped 0.02-0.95 (about a third of sampled personas lie). Intercept: `lie-rule@1` -1.5
   (calibrated for `behaviour-map@1`), `lie-rule@2` -0.95 (D-CM74: brings the rate under the more open `behaviour-map@2` back to 0.35;
   same draws, so a persona that lies under @1 also lies under @2). The drafter is told the fact (or
   "Lie: none") and writes only `stated` and `onCaught`; its demographics line leaves out only the migration background (the auditor sees it all). The lock records `lieDecision` `{rule, p, factId?}` next to `promptVersions["lie-rule"]`. Code builds `caughtWhen`
   (`follow_up:<topic>`, `empathy_statement`, `rapport>=min(0.9, rapportStart+0.15)`, no gate at rapportStart ≥ 0.9), `maintainStance`
   (a behaviour description by style) and `doNotAdd` (content details by topic). Strict JSON schema. **Numbers never come from the LLM**:
   the schema offers only coarse enums (rapport gate none/low/medium/high is mapped to a threshold by code: since `ice-gates@2`, #163,
   rapportStart + 0.1/0.2/0.3, capped at 0.95 and dropped when it cannot sit above the start; @1 used absolute 0.35/0.55/0.7), and the guard rejects any
   digit or spelled-out number in LLM text (`binding/guards.ts`); the candidate is also run through `validateCase` and its persona
   errors feed the repair loop. Fixed-wording facts (numbers, body-map label) cannot be reworded.
5. **audit** (`audit/`, `case-audit@4`, separate call, `--audit-model`, default = drafting model): medical (lay is a subset of the truth,
   plausible course, nothing against pertinent negatives) and world (job, family names, place, age) -> findings
   `{severity, path, problem, fix}`. Error findings go back to the drafter, max 2 rounds, else the run fails.
   The auditor prompt (`case-audit@4`) also gets the guideline excerpt texts the module cites (the excerpts file is hashed into the lock). Severity rubric: `error` only for a concrete contradiction with a named fact or cited
   excerpt, or a world inconsistency with the dataset row; opinions are `warn`. Every finding carries `evidence {ref, quote}`; code
   demotes an error with an unknown ref or a quote not found in that source to `warn` (recorded in the lock's `auditRounds`). In repair
   rounds the auditor gets the previous findings and states fixed / not_fixed for each. The auditor runs with `--audit-reasoning`
   (default `medium`; the drafter stays at its default); the reasoning level is part of the cache key.
   Since `case-audit@4` (#148) it sees every lie field (`stated`, `caughtWhen`, `onCaught`, `maintainStance`, `doNotAdd`) and checks their form.
   TODO: the auditor should ideally be another model family than the drafter.
6. **assemble** (`assemble.ts`, pure): module facts + `registry/.../*.assembly.json` (author-written scenario, trigger vocabulary
   from `QUESTION_TOPICS`, numeric facts, exam, labs; the only place besides the module where numbers live) + binding -> `MvpCaseFile`.
7. **writer** (`writer.ts`): `validateCase` (imported from the engine) + lints (B7 purity on the biography, B3 no numbers in LLM text,
   lie form #148: `doNotAdd` holds no meta rules like "digits" / "medical terms", `maintainStance` is no spoken line, every lie rapport gate is above `rapportStart`;
   ICE rapport gates above `rapportStart`, #163; flatness warnings, #161, see below);
   writes `cases/generated/<id>.case.json` and `<id>.lock.json` only if everything passes.

## Determinism model

Every LLM call goes through `src/llm.ts`: strict Structured Outputs from a zod schema; cache key = sha256 of (prompt version, model,
messages, JSON schema, params incl. seed); responses stored as `cache/<key>.json` without timestamps. **Replay is the default**
(a miss is an error, never a paid call), so a re-run is byte-identical. The lock file records input hashes (module, assembly,
dataset row, guideline excerpts), prompt versions, models per stage, cache keys, and the non-error audit findings. The lock has no
`mode`: the lock of a live run and of its replay are byte-identical (tested). Identical repair prompts hit the cache,
so a stuck repair loop costs nothing extra.

## Cost guard

`--live` needs an explicit yes (global rule; see `coordination/BUDGET.md`). Before every live call the guard computes spent + worst-case
estimate (input chars/3, a conservative estimate; output at max tokens). **`--max-usd` (default 1.5) is per process**: a second process
starts again at 0. Spend across processes accumulates in `--budget-ledger <file>` (default `spikes/case-factory/cache/spend.json`,
local, gitignored: a per-machine counter, the team ledger is `coordination/BUDGET.md`; new `cache/<key>.json` files of a live run ARE committed, tests replay from them) and is checked against `--max-usd-total` if given (`BudgetExceededError`, before the call). Usage is logged via the
engine's usage recorder (`VIP_WHO`, `VIP_ISSUE`). A model without an entry in `packages/shared/src/pricing.ts` is refused (only
`gpt-5.4-mini` and `gpt-4.1-mini` are priced; add the price before using a stronger `--audit-model`). Tests use a fake transport only.
A paid answer that does not parse is stored raw in `cache/failures/<key>.json` and never paid twice; replaying it re-raises the parse error.

## How to review a generated case

Open the `.case.json` and its `.lock.json`: check the facts (`truth` and `lay`) against the module's cited excerpts
(`guidelines/*.excerpts.md`), read the lie and ICE, and the lock's `findings`. Everything stays `review: "unreviewed"` until the
medical teammate signs off; the author-judgement constraint weights are marked `weightBasis: "author_judgement"`.

## Review aids (#161, free)

- **Difficulty tags** (`review/difficulty.ts`): derived from content, not stored: lie, gated facts (vague first, rapport- or
  follow-up-gated, untrue), style/disclosure, hidden and rapport-gated ICE, low starting rapport -> easy/medium/hard. Heuristic weights
  until calibrated on student runs.
- **Flatness lints** (`lints.ts`, warnings only, shown in the writer and Case lab warnings): `L-flat-gates` (no gated fact),
  `L-flat-ice` (every ICE item spontaneous), `L-overcooperative` (open, no lie, rapportStart ≥ 0.6), `L-flat-persona` (neutral,
  average, open).
- **Batch diversity report** (`review/report.ts`, `npm run case -- report`): per persona name, demographics, behaviour, lie,
  difficulty and flatness; name repeats; demographic mismatch (TVD) against the dataset excerpt, informational only (no sampling
  change, D-CM59); `--sample` runs the sampler alone.
- **Objective -> fact -> checklist trace** (`review/trace.ts`, `report --trace`): reuses the engine's #140 linking. The angina
  assembly still has plain-string objectives (not traced); the assembly schema accepts structured ones since #161.

## Limits and stubs

- One disease (angina-stable), one hand-written module and assembly file. *(Superseded, kept: four modules now, angina-stable, pneumonia-cap, t2dm-newonset, migraine-noaura, each with assembly and assembly-v2.)*
- The dataset excerpt has 6 rows; the constraint layer knows only age, sex, timeline and household checks.
- Live generation has happened (see "Regenerated cases"): `seed` + `reasoning_effort: none` on gpt-5.4-mini works, and the cache of
  the two committed cases is committed. Test fixtures (`test/fixtures`) are still hand-written model outputs served through the transport seam.
- **Known assembly weaknesses of `assembly@1` (was the default; since 2026-11-28 23:10 `assembly@2` is the default, #150):** smoking starts at age - 30 (starts at 28 to 43); the
  "medication adherence" objective has no medication fact; RF-gi-alarm (weight loss, bleeding) is not emitted as a pertinent negative;
  the under-threshold constraints differ by sex (women under 65 weight x0.5, men under 55 only a warning). `assembly@1` stays the default
  because the committed cache was recorded with it: any change of facts changes the prompts and misses the cache.
- Medical content stays `review: "unreviewed"` (D-CM67: AI review only) until a teammate with medical background signs off.

## `assembly@2` (#150)

Select with `--assembly assembly@2` (CLI) or `createRealStages({ assemblyVersion: "assembly@2" })`. The rules live in
`registry/diseases/<slug>.assembly-v2.json` (overlay; the @1 files stay untouched so the committed lock hashes hold). It changes:
1. **Smoking:** start age 16-18, drawn per (seed, row); personas of 60 and over quit 2-10 years ago (years of smoking exclude them; texts say "gave it up N years ago").
2. **Medication:** fact `F-med-bp` (blood-pressure tablet, lay wording, often forgotten) for the "medication adherence" objective.
3. **Pertinent negative** from RF-gi-alarm: no difficulty swallowing, weight loss, bleeding or anaemia (case file only).
4. **Constraints:** both below-threshold constraints are sampling weights x0.5 (author judgement, to be reviewed) instead of a silent weight vs a warning.

`assembly@2` changes the LLM prompts (facts), so a replay is a cache miss until a **paid regenerate** is approved (CM, BUDGET line);
the lock then records `promptVersions.assembly = "assembly@2"` and the overlay hash. The default flips to @2 only with that regenerate.

**Provenance marker (default on, #150):** every written case carries `provenance {source: "case-factory", llmDrafted: true, generator, assembly}`
(CONTRACTS §1 0.3.6; optional, hand-written cases stay valid). It is added after the LLM stages, so the cache still hits; the two committed
cases were regenerated by free replay to get it.

## Open items

- The disease drafter (`disease/draft.ts`) is not wired into the CLI (the module is hand-written).
- A paid regenerate with `--assembly assembly@2` for the committed rows, then make @2 the default (needs approval). **Done 2026-11-28 23:10 (MN, $0.030, together with persona-enrich@3).**
- Structured learning objectives (#140) for generated cases: the objective list is still plain strings, so `F-med-bp` is not linked as evidence.
- The Case lab (#142) does not yet show a tag from `provenance`.
- No text-engine smoke test: a generated case has never been played through the interview engine.
- The auditor is the same model family as the drafter by default (independent errors would be better).
- The shipped case history is stable by construction; the production `cases/angina-stable-001.case.json` still has the "6 weeks, more
  frequent" onset that contradicts stable disease (tracked in #138, not edited here).

## Regenerated cases (#146, #147, #148)

*(2026-11-29: `cases/generated/` holds more than listed below: dataset rows angina r0 to r4, pneumonia r2 / r3, t2dm r0 to r3, and keep-person swaps Walter → angina and Frank → t2dm. The folder is the source of truth.)*

The committed `cases/generated/gen-angina-stable-r{0,2}-s7.*` and their cache entries were regenerated live on 2026-11-28 (gpt-5.4-mini, $0.028; BUDGET line "case-factory regenerate"). They include the persona streams per seed and row, names drawn in code, behaviour from OCEAN (`behaviour-map@1`, `persona-enrich@2`), and the lie rule (`lie-rule@1`, `binding-draft@2`, `case-audit@4`). Both passed the audit in one round with 0 findings:
- **Row 0:** Detlef Huber, 58, no lie (p 0.02).
- **Row 2:** Angelika Schmitt, 71, lies about F-smoking (p 0.42, gate `rapport>=0.65`).

Replay is byte-identical again, so the Case lab (#142) serves both rows. #163 re-ran both (after the #149/#150 regenerate below) as a free replay (no LLM call): the case
files are unchanged (neither cached draft uses an ICE rapport gate, both names are pre-1980), the locks gained `names@2` and `ice-gates@2`. Older cache files from before these changes stay in `cache/` unused. Do not edit the cache by hand.

**behaviour-map@2 + lie-rule@2 regenerate (#163, D-CM74, 2026-11-29, gpt-5.4-mini, $0.041, 10 calls; BUDGET line #163).** r0 and r2 seed 7
were regenerated with the new defaults (the persona enrichment hit the cache; only binding and audit were new). Under @2 r2 seed 7 no
longer lies (p 0.42 -> 0.09), so the lying demo patient is now **r2 seed 1** (same dataset row, new seed, found with the free sampler).
All three passed the audit in one round; replay is byte-identical.
- **r0 s7:** Detlef Huber, 58, neutral/terse/open, rapport 0.55 (was average, 0.61), no lie (p 0.04). Easy.
- **r2 s7:** Angelika Schmitt, 71, verbose/chatty/open, rapport 0.63 (was average/minimising, 0.50), no lie (p 0.09). Medium; `L-overcooperative`.
- **r2 s1:** Heike Fuchs, 71, stoic_minimiser/average/minimising, rapport 0.49, lies about F-smoking (p 0.75, gate `rapport>=0.64`). Hard.
The pre-#163 r0/r2 s7 cache entries stay in `cache/` and replay with `--behaviour-map 1`.

## persona-enrich@3 (#149; the default since the paid regenerate of 2026-11-28 23:10, MN, $0.030)

`--enrich-version 3` (or `createRealStages({ enrichVersion: "persona-enrich@3" })`): English occupation (label map in
`src/persona/occupation.ts`, German term kept as lock input `dataset-occupation-de:<term>`), a code-drawn former
occupation for retired rows, and a no-dialect/no-accent rule. (Superseded by that regenerate, kept:) The default stays `persona-enrich@2` so the committed cache
keeps replaying; @3 needs a paid regenerate. The `germanLeakCaseLint` (warning) flags German dataset values, "Nicht
zutreffend" and soft hyphens in LLM text.

## More diseases (#204, #186; all `review: unreviewed`)
Three modules derived from the authored, reviewed cases (no new medical claims; no LLM): `migraine-noaura`, `pneumonia-cap`, `t2dm-newonset` (each `registry/diseases/<slug>.module.json`, `.assembly.json`, `.assembly-v2.json` (empty overlay), and `guidelines/<slug>.authored-case.excerpts.md`). The excerpts are quotations of `cases/<case>.case.json`, not a guideline; the module author's own choices (age/sex bands, differentials, red-flag grouping, risk-factor strength) are marked `unreviewed` in the module/excerpts. The module `setting` now accepts `GP|ED|hospital` (pneumonia is ED). Dropped from the assemblies because persona data comes from the dataset row: the job and household facts (`F-work`, `F-living`), persona-specific bracket text and the authored untruths (lies are code-chosen, #148; t2dm `F-diet` is lie-eligible). Migraine rejects men with a hard `ageMax: 0` band (the schema has no sex-only exclusion). On the committed 6-row dataset: pneumonia accepts rows 1-3, t2dm rows 0, 1, 4, 5 (row 1 with a warning), migraine only row 5 (warning, age band). Tests: `test/modules.test.ts`.
