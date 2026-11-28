# case-factory spike (#128)

Offline prototype of the case factory from the design in #125 (issue 125, sections 2.3 registry, 3.3 explain,
guardrails B1-B8) and the task #128: a disease module (from a guideline) and a persona
(from a dataset row) are fused by an LLM into a case file, checked by code and by a separate LLM audit, and written to
`cases/generated/`. **Spike only:** no runtime wiring; nothing in `apps/` or the engine loads `cases/generated/` (the case
repository reads `cases/*.case.json`, not subfolders; a test covers this). Medical content is `review: "unreviewed"` /
`llm_drafted`.

## CLI

```
npm run case -- generate --disease angina-stable --row 0 --seed 7                 # replay (free)
npm run case -- explain  --disease angina-stable --row 0 --seed 7                 # why (not) possible
npm run case -- generate --disease angina-stable --row 0 --seed 7 --live --max-usd 1.5 [--model gpt-5.4-mini] [--audit-model <m>]
```

`--row` is 0-5 (the committed dataset excerpt has 6 rows). Disease modules live in `registry/diseases/<slug>.module.json`
(+ `<slug>.assembly.json`, see below).

## Pipeline (`src/pipeline.ts`, stages swappable via `Stages`)

1. **disease**: load + zod-validate the module (part B: `disease/schema.ts`; every item cites a guideline excerpt).
2. **persona**: dataset row (demographics, never LLM-chosen, B8) + independent seeded OCEAN/behaviour (`persona/sample.ts`) +
   LLM enrichment (non-medical biography/family, `persona-enrich@1`) with the **purity lint** (B7, EN+DE) and 2 repair rounds.
3. **constraints** (part C, `constraints/`): module age/sex constraints (hard / warn / weight) plus timeline and household checks.
   Runs before fusion **and again after the audit**; a hard failure stops the run with an `explain` line such as
   `row 0: 58-year-old man, ... person is 58 (hard) -> rejected`.
4. **fusion** (`binding/`, `binding-draft@1`): the LLM drafts opener, mood, inner monologue, ICE (idea/concern/expectation), persona
   wording (`factOverrides`), at most one lie (with `caughtWhen`) and gates. Strict JSON schema. **Numbers never come from the LLM**:
   the schema offers only coarse enums (rapport gate none/low/medium/high is mapped to a threshold by code), and the guard rejects any
   digit or spelled-out number in LLM text (`binding/guards.ts`); the candidate is also run through `validateCase` and its persona
   errors feed the repair loop. Fixed-wording facts (numbers, body-map label) cannot be reworded.
5. **audit** (`audit/`, `case-audit@1`, separate call, `--audit-model`, default = drafting model): medical (lay is a subset of the truth,
   plausible course, nothing against pertinent negatives) and world (job, family names, place, age) -> findings
   `{severity, path, problem, fix}`. Error findings go back to the drafter, max 2 rounds, else the run fails.
   TODO: the auditor should ideally be another model family than the drafter.
6. **assemble** (`assemble.ts`, pure): module facts + `registry/.../*.assembly.json` (author-written scenario, trigger vocabulary
   from `QUESTION_TOPICS`, numeric facts, exam, labs; the only place besides the module where numbers live) + binding -> `MvpCaseFile`.
7. **writer** (`writer.ts`): `validateCase` (imported from the engine) + lints (B7 purity on the biography, B3 no numbers in LLM text);
   writes `cases/generated/<id>.case.json` and `<id>.lock.json` only if everything passes.

## Determinism model

Every LLM call goes through `src/llm.ts`: strict Structured Outputs from a zod schema; cache key = sha256 of (prompt version, model,
messages, JSON schema, params incl. seed); responses stored as `cache/<key>.json` without timestamps. **Replay is the default**
(a miss is an error, never a paid call), so a re-run is byte-identical. The lock file records input hashes (module, assembly,
dataset row), prompt versions, models per stage, cache keys, and the non-error audit findings. Identical repair prompts hit the cache,
so a stuck repair loop costs nothing extra.

## Cost guard

`--live` needs an explicit yes (global rule; see `coordination/BUDGET.md`). Before every live call the guard computes spent + worst-case
estimate (input chars/4, output at max tokens) and throws `BudgetExceededError` above `--max-usd` (default 1.5). Usage is logged via the
engine's usage recorder (`VIP_WHO`, `VIP_ISSUE`). A model without an entry in `packages/shared/src/pricing.ts` is refused (only
`gpt-5.4-mini` and `gpt-4.1-mini` are priced; add the price before using a stronger `--audit-model`). Tests use a fake transport only.

## How to review a generated case

Open the `.case.json` and its `.lock.json`: check the facts (`truth` and `lay`) against the module's cited excerpts
(`guidelines/*.excerpts.md`), read the lie and ICE, and the lock's `findings`. Everything stays `review: "unreviewed"` until the
medical teammate signs off; the author-judgement constraint weights are marked `weightBasis: "author_judgement"`.

## Limits and stubs

- One disease (angina-stable), one hand-written module and assembly file; disease **drafting** from excerpts (`disease/draft.ts`) exists
  but is not wired into the CLI (no live run yet).
- The dataset excerpt has 6 rows; the constraint layer knows only age, sex, timeline and household checks.
- Persona facts for smoking (pack-years) are not drawn; the assembly file carries fixed exposure facts.
- Test fixtures (`test/fixtures`) are hand-written model outputs served through the transport seam; no live API call was ever made,
  so `seed` + `reasoning_effort: none` on gpt-5.4-mini is unverified (adjust `paramsFor` on a 400).
- Auditor and drafter are the same model family by default.
