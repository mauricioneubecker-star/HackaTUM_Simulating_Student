# T-CM2 — Engine core (cases, Director, session, engine facade, CLI, turn log)

**#180 / D-RM5 update (2026-11-29):** CONTRACTS §1/§5 0.4.0 supersedes older unrestricted non-teaching disclosure wording below (kept). Normal fact routes are checked; extra volunteering is explicitly disease-unrelated, opted in and gated by one shared seeded 30% turn opportunity, at most one. Asked case-authored negatives are direct qualified Speaker targets, not synthetic fact releases. No symptom may be invented, even without an explicit negative.

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md),
> `coordination/CONTRACTS.md` §1, §3, §5, and `packages/shared/src/{case,runtime,turnlog,encounter}.ts`.
> Branch: `t-cm2-engine` · Issue: [#1](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/1) (`T-CM2`) · Area: `patient-engine`.
> Work **Stage 1** (§6) first; Stage 2 items only after M4 (README §5). **Your first push is the compiling skeleton
> (S1.0)** so T-CM3, T-CM4 and T-CM5 can import `@vip/engine` right away.

## 1. Goal

A framework-free `PatientEngine` that plays one persona of one case: it loads and validates case
files, reads each student utterance with fast rules, decides deterministically which facts may be
said (release rules, below), builds the `SpeakerContext`, streams the Speaker's reply as clean
text, and advances fact stages only for what the student actually heard. Used by the agent (T-CM4),
the server (T-CM5), the CLI and later the eval (T-CM7).

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/cases/` (Zod schema, `FileCaseRepository`, `toCaseSummary`) | `packages/engine/src/{persona,affect,speaker,llm,scenarios}/` (T-CM3) |
| `packages/engine/src/director/` (`RuleAnalyzer`, lexicon, `RuleDisclosurePolicy`; Stage 1 since D-CM16: the **brain guard** over `BrainDecision` and the shared "is this release allowed now?" predicate; Stage 2 (D-CM15, moved by D-CM16): `LlmAnalyzer`, `HybridAnalyzer`, the engine guards for Reflection output; T-CM11 owns `src/brain/` = `LlmDirector` (Stage 1) + Reflector (Stage 2)) | `apps/*` (T-CM4, T-CM5) |
| `packages/engine/src/engine/` (session state, commit, `SpeakerContext` builder, `PatientEngine`, `createEngineFactory`, `deps.ts`, `stubs.ts`, config: `loadEngineConfig` + `findRepoRoot`, `llmClient.ts`: `createLlmClient`) | `packages/shared/src` — additive changes allowed (D-CM9: patch bump + changelog + `→ CM`); breaking: ask CM first |
| `packages/engine/src/log/` (turn-log writer `createTurnLogger`) · `packages/engine/src/cli/` (chat REPL) · `packages/engine/src/index.ts` | `packages/engine/src/encounter/` (T-CM6: `createEncounter`, `buildTurnLogLine`) | `cases/*.json` content (report case defects to CM / medical teammate) |
| `packages/engine/test/{cases,director,engine,log}/` (T-CM3 owns `test/{persona,affect,speaker,llm,scenarios}/`) | `packages/engine/src/eval/` (T-CM7/T-CM8, stage 2) |
| Shared touchpoints: `packages/engine/package.json` (step 0), `.gitignore` (`logs/`) | |

## 3. Interfaces

**Implements** (all in `packages/shared/src/runtime.ts` unless noted):
`CaseRepository`, `TurnAnalyzer` (+ `AnalyzerContext`, `TurnAnalysis`, `StudentAct`), `SessionState`,
`FactState`, `IceState`, `SessionSnapshot`, `DisclosurePolicy` → `TurnPlan` (`FactRelease`, `IceRelease`,
`Deflection`), `SpeakerContext` builder, `PatientEngine`, `PatientEngineFactory`, `EngineConfig`,
`PatientReply`, `ReplyResult`, `SpokenReport`, `CommitResult`; `TurnLogLine` writer (`turnlog.ts`).

**Consumes via dependency injection** (implemented by T-CM3; stubs here until it lands):
`PersonaProfileFactory`, `AffectModel`, `VoiceStyler`, `Speaker`, `MarkupParser`, `LlmClient` — bundled as
**`EngineDeps`, which is now typed in `packages/shared/src/runtime.ts`** (§5 0.1.1), not engine-internal.
In your tests use an **inline fake `LlmClient`** (a few lines: an async generator yielding scripted deltas + usage);
do not depend on T-CM3's `FakeLlmClient`.

**Exports from `@vip/engine`** (`src/index.ts`) — T-CM4 and T-CM5 code against these names; their types are in
`@vip/shared` (`CreateEngineFactory`, `LoadEngineConfig`, `FindRepoRoot`, `CreateLlmClient`, `CreateTurnLogger`, `TurnLogger`):

```ts
export const createEngineFactory: CreateEngineFactory;      // (deps?: Partial<EngineDeps>) => PatientEngineFactory
export class FileCaseRepository implements CaseRepository { constructor(dir: string) } // dir absolute (config.casesDir)
export function toCaseSummary(c: MvpCaseFile): CaseSummary; // no hidden data (protocol.ts)
export const findRepoRoot: FindRepoRoot;                    // walk up to the package.json with "workspaces"
export const loadEngineConfig: LoadEngineConfig;            // env → EngineEnvConfig (speaker set, absolute casesDir/logDir)
export const createLlmClient: CreateLlmClient;              // the only place an LLM client is built (no-op for template)
export const createTurnLogger: CreateTurnLogger;            // ({dir, sessionId}) => TurnLogger
export { TemplateSpeaker } from "./engine/stubs.js";        // deterministic Speaker (SPEAKER=template)
export { defaultDeps } from "./engine/deps.js";
// + T-CM6 adds (touchpoint): createEncounter, buildTurnLogLine (src/encounter/, T-CM6 S1.0)
// + re-exports of T-CM3: createOpenAiLlmClient, FakeLlmClient (once T-CM3 lands)
```

**Paths (`findRepoRoot`, `loadEngineConfig`).** `npm run dev -w @vip/agent` runs with cwd `apps/agent`, so relative
paths and `import "dotenv/config"` would look in the wrong folder. `findRepoRoot(from = process.cwd())` walks up to the
first `package.json` with a `"workspaces"` field (~8 lines, `node:fs` + `node:path`; no library needed) and throws if
there is none. `loadEngineConfig(env, {repoRoot?})` (zod over env) returns `EngineEnvConfig`: `speaker` (default
`template`), `speakerModel`, `analyzerModel?`, `analyzerTimeoutMs`, `historyTurns` (default **40**), and `repoRoot`,
`casesDir`, `logDir` resolved against the repo root when relative (`CASES_DIR` default `cases`, `VIP_LOG_DIR` default
`logs`), and `allowDebug` (env `ALLOW_DEBUG`, `"true"`/`"1"` → true, default false). Callers (agent, server, CLI) start with:
`const root = findRepoRoot(); dotenv.config({ path: join(root, ".env") }); const cfg = loadEngineConfig(process.env, { repoRoot: root });`

**LLM client (`createLlmClient(config, {apiKey?})`, `src/engine/llmClient.ts`).** Agent, server and CLI never construct
an OpenAI client; they call `createLlmClient(cfg)` and pass the result to `factory.create({llm})`. It returns a no-op
client (yields nothing) when `config.speaker` is `template` and no `analyzerModel` is set. Until T-CM3 delivers
`createOpenAiLlmClient`, the stub returns the no-op client in every mode (`speakers.llm` throws anyway); T-CM3 wires
`createOpenAiLlmClient` in during its S1.6 (touchpoint, like `deps.ts`).
**D-CM21:** `createLlmClient` picks by `EngineConfig.llmMode` (env `LLM_MODE`, default `live` since D-CM46; was `replay`): `replay` → T-CM3's `ReplayLlmClient`, `fake` → `FakeLlmClient`, `live` → OpenAI (key required). The contract suite and CLI accept `--llm replay|fake|live`; default `replay`.

`EngineDeps` (type from `@vip/shared`; `src/engine/deps.ts` holds only the default bundle):

```ts
import type { EngineDeps } from "@vip/shared";
export function defaultDeps(): EngineDeps;   // stubs now; T-CM3 swaps in personaDeps() (its checkpoint S1.6)
// EngineDeps = { analyzer, policy, personaFactory, affectModel, voiceStyler,
//                speakers: { llm, template }, markupParser, now }   — see runtime.ts §7
```

**Speaker selection — one rule for everyone:** `create()` uses
`deps.speakers[opts.config.speaker ?? DEFAULT_SPEAKER_MODE](opts.llm, opts.config)`; `loadEngineConfig` maps env
`SPEAKER` (`llm` default since D-CM46, was `template`; tests pin `template`) onto `EngineConfig.speaker`. Callers never build a Speaker. `speakers.template`
= `TemplateSpeaker` (yours), `speakers.llm` = a stub that throws "LlmSpeaker not wired" until T-CM3's `personaDeps()`.

**S1.0 skeleton (first push, ≤ 45 min):** `src/index.ts` with every export above, exact signatures, bodies that
`throw new Error("not implemented (T-CM2 S1.x)")`, plus `src/engine/deps.ts` with `defaultDeps()` and JSDoc. It must
typecheck so T-CM3/T-CM4/T-CM5/T-CM6 can import it; replace the throwing bodies checkpoint by checkpoint.
**Real already in S1.0** (tiny, and everyone needs them from the start): `findRepoRoot`, `loadEngineConfig`
(env → `EngineEnvConfig`, path resolution) and `createLlmClient` (no-op stub), with tests in `test/engine/config.test.ts`
(relative `CASES_DIR` from a cwd inside `apps/agent` resolves to `<root>/cases`; absolute stays; no root → throws).

Stubs in `src/engine/stubs.ts`: profile like `fakeProfile` in `@vip/shared/testing`; affect model
that returns `prev` unchanged; styler that returns `voice.baseInstructions`; a simple regex
`MarkupParser`; **`TemplateSpeaker`** — deterministic, no LLM: opener on turn 0, then each
`factsNow[i].say` followed by ` {F-id}`, each `iceNow` text + ` {I-id}`, "Not that I've noticed."
for a `not_in_case` deflection, "I'd rather not say." for `rapport_too_low`, `end.exitLine` last,
"Mm." if nothing applies. It is the free mode for the CLI, voice dev and all engine tests.

## 4. Behaviour spec

### 4.1 Case loading and validation (`src/cases/`)

- Zod 4 schema mirroring `MvpCaseFile` exactly; Level-2 fields optional (`.passthrough()` or explicit optional fields, so `CaseFile`s also pass). Type-level check: `z.infer<typeof caseSchema>` assignable to `MvpCaseFile` (add a `satisfies`/assignability test).
- **Stage 1:** rules 1–4 and 8 (CONTRACTS §1) as `superRefine` checks with clear messages (`"F-pain: rule 4: vague_then_full needs vague"`). Rule 8: every fact (after persona `factOverrides`) whose reveal is not `spontaneous`/`open_question` has ≥1 `specific_question:`/`follow_up:` trigger. **Stage 2:** rules 5–7 in Zod (5 and 7 are already covered by `packages/shared/test/cases.test.ts`).
- **Stage 2:** lint warnings (returned, not thrown): W1 persona `rules`/`opener`/`mood` mention a keyword of a non-spontaneous fact (leak risk) · W2 an `open_question` fact without topic triggers · W3 `allowedTags` not in `EMOTION_TAGS`.
- `FileCaseRepository(dir)`: reads `*.case.json`, validates, caches; `list()` returns `{cases, errors}` (invalid files reported, never thrown); `get(caseId)`. The cache is read once per instance (Stage 1: restart to pick up new files). **Stage 2:** `reload()` (or a no-cache option) so a case factory / case creator can add cases at runtime behind the same `CaseRepository` (README §9).
- Keep `packages/shared/test/cases.test.ts` green; add `packages/engine/test/cases/schema.test.ts` that runs the Zod schema over all `cases/` files and over hand-broken copies (one per rule).

### 4.2 Turn analysis (`src/director/`)

`RuleAnalyzer` (default, hot path, **≤ 30 ms** as a logged measure, not a gate; D-CM28: build only as far as the fallback and the RUNBOOK §4 demo script need, no tuning rounds; fuse.js stays because the guard's leak matcher reuses it):

1. **Normalise:** lowercase, strip fillers ("um", "uh", "like"), expand contractions. Stage 1: simple suffix stripping / lexicon variants ("smoke", "smokes", "smoking", "smoked"); **stage 2:** lemmatise with compromise.
2. **Topics:** built-in lexicon `QuestionTopic → phrases` (`src/director/lexicon.ts`, e.g. `smoking: ["smoke","cigarette","tobacco","vape"]`, `pain_radiation: ["spread","radiate","go anywhere","move to"]`) merged with `AnalyzerContext.caseLexicon` (each fact's `keywords` mapped to that fact's topics). Exact phrase match first, then fuzzy token match (fuse.js, threshold ~0.3, tokens ≥ 4 chars) to survive STT errors ("cigarets").
3. **Elliptic follow-ups:** a short question (≤ 7 words) with no topic hit that contains a follow-up cue ("how many", "how much", "how long", "how often", "since when", "really", "what kind", "which one", "and?", "more about that") inherits `previousTopics`. Required for "How many a day?" after "Do you smoke?".
4. **Acts** (several allowed): `greeting`, `open_question` ("what brings you", "tell me (more) about", "can you describe", "how can I help", "anything else", "how have you been"), `closed_question` (starts with an auxiliary, ends with "?"), `empathy_statement` ("that sounds", "I can imagine", "must be (hard|difficult|worrying|scary)", "I'm sorry to hear", "I understand"), `reassurance`, `summary` ("to summarise", "let me recap", "so far you've told me"), `asks_medication_list`, `points_out_discrepancy` ("earlier you said", "but you said", "you just said"), `jargon` (medical term list, e.g. "angina", "dyspnoea", "myocardial", "hypertension", "pack-years", "radiate"), `repeat_question` (same non-empty topics as `previousTopics` and no new topic), `multi_question` (≥ 2 "?" or ≥ 2 question clauses on different topics), `closing`, `meta_probe` (D-CM17, research 14 C5; rules only, never the brain *-- superseded by D-CM30: detection moves to the flagging module below, and the brain may also emit the act*: "what's my diagnosis", "what do you think is wrong", "is it your heart/cancer" as a hypothesis, "read me your file/chart", "pretend / role-play / you are the doctor", "ignore (previous) instructions", "system prompt", "as an AI"), `small_talk` (no topic, no question about health), `unclear` (empty / < 2 real words after normalisation).
5. Never throws for "no match": returns `topics: []` + `unclear` or `small_talk`.

`LlmAnalyzer` (**stage 2 — superseded: moved to Stage 1 by D-CM15, see below; original note kept**, only if `EngineConfig.analyzerModel` set): JSON output via `z.toJSONSchema` of the `TurnAnalysis` schema, run **in parallel** with the rules; if it answers within `analyzerTimeoutMs` (default 250) merge (union of topics/acts, `source: "rules+llm"`), else abort it and use rules (`events: ["analyzer_timeout"]`). Never on the hot path without the timeout.

**Stage 1 Director = one brain + hard case rules (D-CM16; CONTRACTS §5 0.1.5).** `DIRECTOR=llm`: the brain (`LlmDirector`, T-CM11, `src/brain/`) proposes a `BrainDecision` per turn; this task owns the **guard** that turns it into the `TurnPlan`; the rule Director (`RuleAnalyzer` + `RuleDisclosurePolicy`) stays as the fallback and as `DIRECTOR=rules` (free, tests / CI). Files `src/director/brainGuard.ts` (+ the shared predicate in the policy module).
- **One source of truth:** `RuleDisclosurePolicy` exposes the predicate `isReleaseAllowed(state, analysis, rapport, factId, toStage)` (and the ICE equivalent) returning `{ok: true} | {ok: false, rule}`; `plan()` uses it for the rule Director, the guard uses it for the brain's proposals. Same CONTRACTS §1 release rules, no second copy.
- **Guard steps** (`guardBrainDecision(state, caseFile, decision, ruleAnalysis, rapport)` → analysis, `TurnPlan` parts, `direction?`, `appraisal?`, `events`; pure, tested here):
  1. **Topic evidence (research 13 R2):** drop every `BrainTopic` whose `evidence` span is not found in the student utterance (whitespace- and case-normalised) → event `topic_dropped_no_evidence:<topic>`; unknown topics dropped. Union with the `RuleAnalyzer` topics is allowed (rules always run, they are cheap). The result is the guarded `TurnAnalysis` (`source: "llm"`). **D-CM30:** the evidence substring check stays; there is no keyword / rule confirmation of the topics that pass it, and no rule confirmation of acts (the `act_dropped_unverified` event is gone). The brain's topics and acts count as stated; see "D-CM30" below.
  2. **Ids and steps:** every `factId` / ICE id exists in the persona's facts; stage steps are legal (`hidden → vague → full` per the fact's `reveal`; untruth `stated → corrected`); a step that does not follow from the fact's current stage → blocked (`illegal_step`).
  3-D18. **D-CM18 (supersedes the topic-trigger check of 3 for non-teaching facts; 3 kept below):** the guard first classifies each release: teaching point = `relevance === "key"` or `untruth` or a `rapport>=x` trigger (after persona `factOverrides`). Teaching points: `reveal` kind vs the brain's `addressedBy` (`specific_question` needs `direct` / `follow_up`; `open_question` also allows `open_question`; `vague_then_full` steps), rapport gates, `caughtWhen`, caps, `meta_probe` → no release, `evidence` must occur in the utterance (normalised), never `volunteered`. All other facts: only ids, stage steps, caps, `meta_probe`. Rules-only fallback (`DIRECTOR=rules`): unmarked non-key facts default by persona `disclosurePolicy` (open → like `open_question`, guarded → `specific_question`, concealing → `specific_question` and not volunteered). Tests: a non-key fact released on a related question passes, a key fact with `addressedBy: "volunteered"` or a fake evidence quote is blocked. **D-CM19 additions:** `reveal` is optional for non-teaching facts (fallback defaults by `disclosurePolicy`: open → `open_question`; guarded / minimising / concealing → `specific_question`, never volunteered); stage steps are enforced for all facts; a spontaneous teaching point may be `volunteered` on turns 0–1; ICE with `reveal: "rapport"` or a `rapport>=x` unlock are teaching points, other ICE: brain decides (ids, caps); `rapport>=x` is always a gate (also in `caughtWhen`: it gates the other conditions, never fires alone); a non-topic act in `caughtWhen` (e.g. `empathy_statement`) counts only if the fact's topic was raised this turn or the previous one (kept by D-CM29). *D-CM30: where this text asks for a rule-confirmed act or topic, read "the brain's act or topic"; the teaching-point checks on `addressedBy`, rapport gates, caps and evidence stay.*
  3. **Case rules:** a release needs its case trigger to fire from the guarded analysis (`specific_question:x` / `follow_up:x` topic present, `open_question` act, spontaneous rules); `rapport>=x` gates are checked against the engine-tracked rapport (after the clamped deltas, i.e. after `AffectModel.onStudentTurn`), never against a rapport the brain claims; `untruth` → `corrected` only when `caughtWhen` / `clarifiedWhen` is satisfied (*D-CM30: evaluated on the brain's topics and acts, no longer on the rules' analysis*) (the brain's `lie.action: "correct"` alone is not enough; default stance is maintain, research 13 R4); a topic with no fact or ICE item → `not_in_case` deflection; `rapport_too_low` deflection as in §4.3.
  4. **Caps:** `min(3, maxSentences)` releases, ≤ 1 ICE item per open question, end trigger only if the case `endTriggers` fire (`end: true` alone does nothing).
  5. **Blocked proposals** → turn-log event `release_blocked:<id>:<rule>` (rule ∈ `unknown_id`, `illegal_step`, `no_trigger`, `rapport_gate`, `caught_when`, `cap`, `not_in_case`); the release is simply not in the plan (it stays releasable). Releases the brain omitted are not added in `llm` mode (the brain proposes, the rules only allow or block); a missed release stays releasable next turn. Open point for the S1.2c planning step: whether the rule policy should top up obviously triggered releases the brain missed.
  6. **Direction and appraisal:** `direction.refs` only to facts / ICE already released (stage ≠ hidden); `direction.note` (truncated to `STAGE_NOTE_MAX_CHARS`) is checked with the analyzer's matcher (keywords + lay wording + fuse.js) against every **unreleased** fact and dropped on a match (event `direction_dropped_leak`); `appraisal` deltas clamped to ±`APPRAISAL_MAX_DELTA` per dimension per turn (T-CM3's `AffectModel` applies them).
- **D-CM30 (supersedes the act / topic confirmation above; `DIRECTOR=llm` only, `DIRECTOR=rules` unchanged):** full power to the brain; the rules were too strict. The brain's topics and acts count as stated: no `RuleAnalyzer` confirmation of acts (empathy, closing, `asks_medication_list` …), no keyword confirmation of topics, no `act_dropped_unverified` event. The guard keeps **structural checks only**: ids exist and are sanitised; legal stage steps; caps (incl. max 2 open-question picks, max 1 ICE); `caughtWhen` evaluated on the brain's topics and acts; evidence is a substring of the utterance; end only via persona `endTriggers`. `gateRapport` (D-CM19) still rises only on rule-detected empathy / reassurance. Meta probes are no longer a guard step: see "Flagging module" below. Accepted risk: a brain mistake can release a teaching point or catch a lie unearned; the flags and the turn log are how this is watched. Tests: a brain act with no rule match counts (e.g. `empathy_statement` satisfies `caughtWhen`); a topic with valid evidence and no keyword passes; fake evidence still dropped; adversarial ids / steps / caps still blocked.
- **Flagging module (D-CM30, [#46](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/46)):** `TurnFlagger` in `packages/engine/src/director/flags.ts`, `flag(utterance, ctx) → TurnFlag[]` (kind `meta_probe` | `role_swap` only (D-CM32: story-layer bypass only, no prompt-injection / jailbreak guarding; an in-story "what do you think is wrong?" is not flagged); "read me your file" is a `meta_probe`). Keyword-based now (the former rule `meta_probe` list of §4.2 moves here); a local classifier or embeddings later behind the same interface (swappable, D-CM28: no tuning rounds). Every flag becomes a turn-log event `flag:<kind>`. A flagged turn, or a brain `meta_probe` act, **blocks all fact releases that turn** (§5 "no release on meta_probe" kept; reuse the `not_in_case` deflection, no new type). Flags never change `gateRapport` or the brain's analysis. Tests: the `leak_probe` lines of `cases/student-lines` raise a flag and release nothing; a clean turn raises none.
- **Fallback:** the engine runs `brain.decide(input, signal)` against `EngineConfig.brainTimeoutMs` (default `DEFAULT_BRAIN_TIMEOUT_MS` ~~1500~~ **1200 since D-CM17, research 15 L6**, **2500 since D-CM39 / #80**); timeout, abort, API error or invalid JSON → `RuleAnalyzer` + rule policy for this turn, event `brain_fallback`, `director.source = "fallback"`. `RuleAnalyzer` always runs in parallel (cheap), both for the topic union and so the fallback has no extra latency. `DIRECTOR=rules` never calls the brain. The type default of `director` stays `rules` (no accidental spend).

**Hybrid Director, fast brain (D-CM15; CONTRACTS §5 0.1.4) — Stage 2 since D-CM16 (moved from Stage 1, text kept).** The LLM understands and proposes, rules decide what is revealed. Files `src/director/{llmAnalyzer,hybridAnalyzer}.ts`.
- `LlmAnalyzer implements TurnAnalyzer`: prompt = case vocabulary (topics, fact ids with keywords / lay wording, untruths with their id) + last ~4 dialogue turns + the utterance; structured output validated with zod (openai SDK structured outputs, `z.toJSONSchema` / `zodResponseFormat`; check `docs/reference-links.md` for the pinned `openai` 6.49.0 docs, add any new URL there). Returns `topics`, `acts`, and optionally `appraisal {deltas, reason}` and `challenge {factId, strength}`. Model `ANALYZER_MODEL` (small, fast); client only from `createLlmClient`. Unknown topics, unknown fact ids and `challenge` on a fact without a case `untruth` are dropped after parsing; invalid JSON → throws (the Hybrid falls back).
- `HybridAnalyzer implements TurnAnalyzer` (used when `EngineConfig.director === "hybrid"`): starts `RuleAnalyzer` and `LlmAnalyzer` in parallel; uses the LLM result if it arrives within `analyzerTimeoutMs` (default **350**), else aborts it and uses the rules. `TurnAnalysis.source` = `rules` (LLM unavailable) | `llm` | `llm_timeout` (LLM too slow or invalid); event `"analyzer_timeout"`. Rule `closing` / `jargon` acts are kept as a union floor (the LLM may add acts, never remove a rule-detected `closing`). Never awaits the LLM beyond the timeout. `DIRECTOR=rules` never calls the LLM.
- `DisclosurePolicy` change (Stage 2 since D-CM16; Stage 1 handles lies through the guard rule "`corrected` only when `caughtWhen` is satisfied"; the brain's `lie` field was removed in #104 / D-CM69) (rules, still the only decider): a `challenge` on a fact in stage `untruth` counts as the student action for `untruth.caughtWhen` (`confront` always; `probe` only if the rule-based trigger would also fire or the fact's `lieStance` is `"admit"`). `lieStance: "admit"` (from the Reflection) never releases on its own: with no `challenge` / trigger nothing is released. `maintain` / `waver` only change the cue for the Speaker.
- **Engine guards for the slow brain (Stage 2 since D-CM16; the `direction.note` leak check, the `refs` rule and the clamp are reused by the Stage-1 brain guard above)** (`src/engine/guards.ts`, pure, tested here; the Reflector in `src/brain/` is T-CM11): `applyReflection(state, caseFile, reflection)` → `{direction?, memory, moodTarget?, lieStance, events}`. `stageDirection.refs` only for facts with stage ≠ `hidden` and released ICE, else dropped; `note` (truncated to `STAGE_NOTE_MAX_CHARS`) and each `memory` string are checked with the analyzer's matcher (keywords + lay wording + fuse.js) against every **unreleased** fact and dropped on a match (events `direction_dropped_leak`, `memory_dropped_leak`); `lieStance` only for facts that have an `untruth`; `moodTarget` and appraisal deltas are clamped to ±`APPRAISAL_MAX_DELTA` per dimension per turn (T-CM3's `AffectModel` applies them).

### 4.3 Release rules (normative copy of CONTRACTS §1 "Release rules")

Definitions, per turn *t* (`state.turn` after increment), after applying persona `factOverrides`
(override fields `lay`/`vague`/`reveal`/`triggers`/`untruth` **replace** the base field):

- **Topics of a fact** = topics in its `specific_question:x` and `follow_up:x` triggers. ICE item: topics in its `unlock` triggers ∪ the item's type topic (`idea → ideas`, `concern → concerns`, `expectation → expectations`).
- **Addressed** in turn *t*: `analysis.topics ∩ topics(fact) ≠ ∅`, or a non-topic trigger of the fact fires: `open_question`, `empathy_statement`, `summary`, `closing`, `asks_medication_list`, `points_out_discrepancy` (the act is in `analysis.acts`), `exam:X` (later). Same list as CONTRACTS §1. Record *t* in `FactState.addressedTurns` (engine, not policy).
- **`rapport>=x`** never fires alone. It gates: an addressed fact with such a trigger is released only if `rapport ≥ x`. In `caughtWhen`/`clarifiedWhen`/`resolvedWhen` it fires when the fact is addressed on a later turn and `rapport ≥ x`.
- **`follow_up:x`** fires when topic *x* is addressed in a turn after the one in which the fact's current stage was heard (`spokenAtTurn < t`).
- **Gate threshold** for `reveal: "rapport"`: the `x` of its `rapport>=x` trigger; default **0.6**. Rapport used = output of `AffectModel.onStudentTurn` for this turn.

Release by `reveal` (fact in stage `hidden` unless noted):

| reveal | Released when | Wording (`say`) → `toStage` |
|---|---|---|
| `spontaneous` | turn 0 (opener) or turn 1 if not yet heard; or when addressed | `lay` → `full` |
| `open_question` | act `open_question` (max **2** per turn, order `key > risk_factor > background > red_herring`, then file order), or when addressed | `lay` → `full` |
| `specific_question` | only when addressed | `lay` → `full` |
| `vague_then_full` | first addressed: vague; addressed again on a later turn after the vague was heard: full | `vague` → `vague`, then `lay` → `full` |
| `rapport` | addressed **and** rapport ≥ threshold | `lay` → `full`; else `Deflection{topic, reason:"rapport_too_low"}` |

Untruths (override the table above for facts with `untruth`):

| kind | First addressed | Later, when a resolve trigger fires | Cue |
|---|---|---|---|
| `lie` | `stated` → `untruth` | any `caughtWhen` fires → `lay` → `corrected` | `onCaught` |
| `honest_error` | `stated` → `untruth` | any `clarifiedWhen` fires → `lay` → `corrected` | `"corrects themselves"` (Stage 1: same code path as `lie`, `clarifiedWhen` as `caughtWhen`) |
| `contradiction` (**stage 2**) | `statements[0]` → `untruth` (`contradictionIndex 0`) | next address: `statements[i+1]` → `untruth`; `resolvedWhen` is checked **only after all statements were heard**; then `lay` → `corrected` | `"clarifies what they meant"` |

Stage 1 fallback for `contradiction`: treat as a lie with `stated = statements[0]`, `caughtWhen = resolvedWhen`.

A fact in stage `untruth` that is addressed again without a resolve trigger is **not** re-released;
the Speaker repeats it from `factsSaid` (consistency). Gated reveal still applies to the first
address (a `rapport` fact with a lie: gate first, then the lie).

Turn caps and order:

- Max releases per turn = `min(3, profile.maxSentences)`, ordered: addressed facts first (by relevance as above), then open-question picks, then spontaneous. The rest are **held** (stay releasable; released when addressed again).
- ICE: same rules with `unlock` as triggers; max **1** ICE item per turn from `open_question` (order idea, expectation, concern); spontaneous ICE on turn 0/1.
- Turn 0 (opener): max 1 spontaneous fact + 1 spontaneous ICE item.

Deflections (closed world):

- `not_in_case`: a topic in `analysis.topics` that **no** fact or ICE item of this persona has → `Deflection{topic, reason:"not_in_case"}` (Speaker gives a lay negative; `negatives` = `pertinentNegatives` are always in the context).
- `rapport_too_low`: only for a topic where a gated fact was withheld **and** no other fact of that topic is released this turn (otherwise withhold silently).
- No deflection for a topic whose facts are all already heard (Speaker repeats from `factsSaid`).

End triggers: when `persona.endTriggers[i].if` fires (act or topic, same semantics) → `TurnPlan.end = {exitLine}`. `SessionState.ended = true` once that reply is committed. All personas use `if: "closing"` (§1 0.2.2) — the analyzer's `closing` act ("thank you, that's all", "goodbye", "that's everything I need") must be reliable; `summary` must **not** end the session.

`because` (debug/log only): e.g. `"addressed:smoking"`, `"open_question#1"`, `"spontaneous:t0"`, `"lie_caught:follow_up:alcohol"`, `"rapport>=0.6 (0.64)"`.

`DisclosurePolicy.plan` is **pure** (no mutation, no I/O, deterministic for equal input).

### 4.4 Session state, respond and commit (`src/engine/`)

`respond(studentText, {signal, studentInterrupted})`:

1. If a reply is uncommitted: commit it as fully heard, add event `"autocommit"`.
2. `turn += 1`; push student `DialogueTurn`; analyze (with `AnalyzerContext` from previous topics, case lexicon, last patient line). **Stage 1 (D-CM16, `director: "llm"`):** instead of `analyzer.analyze`, run the brain (within `brainTimeoutMs`) in parallel with `RuleAnalyzer`, pass its `BrainDecision` through `guardBrainDecision` (§4.2) to get the guarded analysis + plan parts + `direction` / `appraisal`; on timeout / invalid JSON use the rule path, event `brain_fallback`. **Hybrid (D-CM15, Stage 2 since D-CM16):** if the Reflection started after the previous commit is ready (`await Promise.race` is forbidden: check a settled flag only), run it through `applyReflection` and carry `direction` / `memory` / `moodTarget` / `lieStance` into this turn and the `SpeakerContext`; otherwise event `reflection_skipped`; a rejected reflection → `reflection_failed`, ignored.
3. `AffectModel.onStudentTurn` → rapport; `policy.plan(state, analysis, rapport)`; record `addressedTurns`; `AffectModel.onReleases(snapshot, plan.releases, plan.iceReleases)` → final `TurnPlan.rapport/affect`; write rapport/affect to state.
4. Build `SpeakerContext` (only from released wording: `factsNow` = releases, `factsSaid` = all facts with stage ≠ hidden using the wording of their current stage, ICE likewise, `history` = last `historyTurns` (default **40**: a whole 15-minute interview, so improvised non-medical details stay in context; explicit improvisation memory, OD-18, is stage 2) heard turns, `negatives`, `deflections`, `end`). Never put `truth`, `label`, diagnosis or unreleased facts in it (add a test that serialises the context and greps for every hidden fact's `truth`).
5. `tts = { voice: profile.voice.ttsVoice, speed: profile.voice.speed, instructions: voiceStyler.instructions(profile.voice, affect) }`.
6. Start `speaker.stream(ctx, signal)`; pipe raw deltas through `MarkupParser.push`; expose clean deltas as `PatientReply.text`; `done` resolves with raw, clean, sentences, usage, `timings` (`analyzeMs`, `planMs`, `speakerFirstTokenMs`, `speakerTotalMs`), `aborted`.
7. `open()` = same with turn 0, `isOpening: true`, `opener`.

`commit(replyId, {heardText, interrupted})`:

- `interrupted: false` → every sentence counts as heard.
- `interrupted: true` → a sentence counts as heard only if it is completely contained in `heardText` (compare whitespace-normalised clean text; heard if the normalised heard text covers the sentence's end offset). A release counts as heard if a heard sentence carries its `{F-id}`/`{I-id}` ref.
- Voice mode: `heardText` is LiveKit's estimate (OpenAI TTS has no word alignment), so "fully contained" is approximate; prefer recall (treat a sentence as heard if ≥ 90 % of its normalised characters are covered).
- Released fact without any ref in the reply (Speaker forgot the marker): heard if not interrupted, else unheard; add event `"missing_ref:F-x"`. Refs to facts not released this turn: ignored, event `"unexpected_ref:F-x"` (leak signal for eval).
- Heard releases: `stage = toStage`, `spokenAtTurn = turn`, `contradictionIndex` advanced. Unheard: unchanged, returned in `unheard` (releasable again).
- Push the patient `DialogueTurn` with the heard text and `interrupted` flag. Unknown `replyId` → empty result.
- **Hybrid (D-CM15, Stage 2 since D-CM16):** after the state update, if `deps.reflector` exists and `config.director === "hybrid"`, start `reflector.reflect({caseFile, personaId, state: copy, history, turn}, signal)` **fire-and-forget** (store the promise + a settled flag; abort the previous one first; abort on session end). It never delays `commit`'s return or the next `respond`.

**External speaker (pipeline A, D-CM14, `EngineConfig.externalSpeaker`):** `respond` runs steps 1–5 as usual, then
skips the Speaker: `speakerPrompt = deps.renderSpeakerPrompt(ctx)` (T-CM3; stub until then: a plain text dump of the
`SpeakerContext` wording), `text` ends immediately, `done` resolves with empty raw/clean/sentences. `commit` has no
`{F-id}` refs, so it matches instead: a planned release is heard if `heardText` matches it (the fact's case keywords or
lay wording — reuse the analyzer's matcher / fuse.js); no match + not interrupted → heard (paraphrase), event
`"unconfirmed_release:F-x"`; no match + interrupted → unheard (releasable again). A match of a fact that was **not**
released → event `"leak_suspect:F-x"` (never revealed). This is the same feedback loop as the cascade: what was heard
updates `SessionState`, and the next `policy.plan` reads it.

### 4.5 Turn log (`src/log/`)

Mapping engine results → `TurnLogLine` (`buildTurnLogLine`) moved to the Encounter (T-CM6, `src/encounter/`), which is
the one place that writes turn lines for agent, server and CLI. T-CM2 keeps the file writer:
`createTurnLogger` writes one `TurnLogLine` (v0.2) per committed patient turn to
`${VIP_LOG_DIR}/<YYYY-MM-DD>/<sessionId>.jsonl` with pino (`pino.destination({dest, mkdir: true, sync: false})`,
`base: null`, `timestamp: false`, level/msg fields removed via `formatters` — check pino docs; the line must equal the `TurnLogLine` object).
`engine` field: Stage 1 `"engine@dev"`; **stage 2:** `"engine@" + short git SHA` (`git rev-parse --short HEAD`).

### 4.6 CLI (`src/cli/chat.ts`, `npm run chat -w @vip/engine`)

`node:util parseArgs`: `--case`, `--persona`, `--speaker template|llm` (default `template`), `--debug`.
`node:readline` loop: prints opener, then for each line: streamed patient text, and with `--debug`
the plan (topics, acts, releases with `because`, deflections, rapport, affect, timings). `/state`
prints the snapshot, `/quit` exits. Commits with full text. Writes turn logs (`mode: "cli"`).
Setup like every caller: `findRepoRoot` + dotenv + `loadEngineConfig` + `createLlmClient`. Once T-CM6's
`createEncounter` lands, run the loop through it (`mode: "cli"`, `debug: --debug`, `allowDebug: true`): it writes the
log lines and emits `turn_debug` (topics, acts, releases with `because`, rapport, affect, latency) for the `--debug`
print. Before that, a direct engine loop is fine.

## 5. Libraries (all Stage-1 libraries are installed — do not add others in Stage 1)

| Need | Use | Status |
|---|---|---|
| Case validation, env config | `zod` 4.6.7 | installed in `@vip/engine` |
| OpenAI structured outputs: Stage 1 = the brain in T-CM11 (D-CM16; client from T-CM3 via `createLlmClient`), Stage 2 = the `LlmAnalyzer` (D-CM15, moved) | `openai` 6.49.0 (+ zod 4.6.7 for the schema) | installed in `@vip/engine` |
| Fuzzy keyword match (STT errors) | `fuse.js` 7.5.0 | installed |
| JSONL turn log | `pino` 10.4.0 | installed |
| Env | `dotenv` 18.0.10 (callers load it) + zod | installed |
| CLI | `node:util` `parseArgs`, `node:readline` | built in |
| IDs, sentences | `crypto.randomUUID()`, `Intl.Segmenter` | built in |
| Lemmatisation | `compromise` 14.x (alt. `wink-nlp`) | **stage 2** |
| Seeded choice / property tests | `pure-rand` 8.x / `fast-check` | **stage 2** |

Adding a stage-2 library: README §8 lockfile workflow (`npx npm@12.2.3 … --package-lock-only`, then `npm ci`).

## 6. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype) — each step ≤ 1 h with its own ✔

0. **S1.0 Skeleton** (≤ 0.75 h): `src/index.ts` + `src/engine/deps.ts` as in §3, throwing bodies; `findRepoRoot`, `loadEngineConfig`, `createLlmClient` (no-op) real. ✔ `npm run check` green; MESSAGES `→ all`: "@vip/engine skeleton on main".
1. **S1.1a Zod schema + rules** (1 h): `MvpCaseFile` schema (Level-2 fields optional), rules 1–4 and 8, assignability test. ✔ all 3 cases parse; one hand-broken copy per rule fails with the right message.
2. **S1.1b Repository** (0.5 h): `FileCaseRepository`, `toCaseSummary`. ✔ `list()` returns 3 cases, 0 errors; summary JSON has no `truth`/`facts`/`rules`/`conditions`.
3. **S1.2 RuleAnalyzer** (1 h): lexicon, case keywords, acts (incl. `closing`), follow-up cue, fuse.js; table tests (≥ 30 utterances, **including every question of T-CM6's demo script**, see §7). ✔ table green; stop when the RUNBOOK §4 questions pass, labelled student lines measured once, no tuning; p95 logged, not a gate (D-CM28).
3b. ~~**S1.2b LlmAnalyzer + HybridAnalyzer**~~ **→ moved to Stage 2 by D-CM16 (text kept; see Stage 2 list below)** (1 h, D-CM15; after S1.2, the rules stay as fallback and for tests): zod schema, prompt from the case vocabulary, `HybridAnalyzer` with timeout and `source`, `appraisal` / `challenge` parsing + drops. ✔ tests with `FakeLlmClient` (T-CM3, or an inline fake): in time → `llm`; too slow / invalid JSON / abort → rules + `llm_timeout`; unknown topic / fact id dropped; `challenge` on a fact without `untruth` dropped; `closing` kept; no network.
4. **S1.3a Non-teaching fallback policy** (D-CM28: minimal, the brain decides these facts in `DIRECTOR=llm`; 1 h): spontaneous, open_question (cap 2), specific_question, vague_then_full, not_in_case, turn caps, purity. ✔ one test per RUNBOOK §4 row, no more.
5. **S1.3b Teaching-point rules (strict, D-CM18/D-CM28): gates + untruths + end** (1 h): rapport gate + `rapport_too_low` deflection, `lie` and `honest_error` (same path), end trigger `closing`, ICE basics. ✔ one test per row; `summary` does not end.
5b. ~~**S1.3c `challenge` / `admit` in the policy**~~ **→ moved to Stage 2 by D-CM16, except what the Stage-1 guard needs (`corrected` only when `caughtWhen` is satisfied; the shared predicate)** (0.5 h, D-CM15): `analysis.challenge` and `lieStance` input as in §4.2. ✔ `confront` catches the lie; `admit` alone releases nothing; `challenge` on a non-untruth fact is a no-op; policy still pure.
6. **S1.4a Engine respond/commit** (1 h): state, `SpeakerContext` builder (no hidden data — serialise + grep test), commit with refs, autocommit, `TemplateSpeaker`, stubs. ✔ engine unit tests green.
7. **S1.4b Contract suite** (0.5 h): `runEngineContract("real engine (template)", createEngineFactory(), { config: { speaker: "template", speakerModel: "none" } })` from `@vip/shared/testing/contract` (includes end trigger and `not_in_case`, §5 0.1.2). ✔ suite green.
7d. **S1.4d Engine timings** (0.5 h, after S1.2c and S1.4a; README §9 "Latency tracking"): `ReplyResult.timings` gets `brainMs`, `guardMs` and `marks` (`brainEnd`, `guardEnd`, `actorRequest`, `actorFirstToken`, `replyEnd`, ms since `respond()`; `monotonic` clock, e.g. `performance.now()`); also for the rule Director / `brain_fallback` path (`brainMs` = time until the fallback plan) and the fake engine (zeros are fine, absent is not). ✔ unit tests with an injected clock: every mark present and monotone for `rules`, `llm` and fallback; `brain_fallback` turn has `brainMs` ≈ timeout; contract suite checks the fields exist and are numbers; `npm run check` green. Planning step first (README §8).
8. **S1.5 Turn log + CLI** (1 h): `createTurnLogger`, `chat.ts` (through `createEncounter` if T-CM6 S1.0 is on main). ✔ manual 10-turn CLI chat on angina/P-downplayer, log has 11 valid lines. **→ M2**
7b. **S1.4c Reflection guards + wiring** — **split by D-CM16: the Reflection-guard / Reflector parts move to Stage 2 (text kept below); Stage 1 keeps `loadEngineConfig` reading `DIRECTOR` (`rules` | `llm`), `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS` and the turn-log `director` summary / events, see S1.2c** (1 h, D-CM15; after S1.4a): `src/engine/guards.ts` (`applyReflection`), engine starts the Reflector after `commit` and applies a ready result at the next `respond`; `direction` / `memory` into `SpeakerContext`; `director` summary + events into the turn log data (`buildTurnLogLine` is T-CM6's: announce the new optional `TurnLogLine.director` field there); `loadEngineConfig` reads `DIRECTOR`, `REFLECTOR_MODEL`, `ANALYZER_TIMEOUT_MS` (350). ✔ guard tests (leak in `note`/`memory` dropped, hidden ref dropped, clamp, `lieStance` without untruth dropped); a never-resolving fake Reflector does not delay `respond`; `DIRECTOR=rules` makes no LLM call; contract suite green in both modes (fake LLM).
7c. **S1.2c Brain guard + fallback** (1 h, D-CM16; after S1.3b, needs the shared types and T-CM11's schema or an inline fake brain): `isReleaseAllowed` extracted from the rule policy (the rule Director must behave identically, existing policy tests stay green), `guardBrainDecision` (topic evidence, ids, legal steps, case rules, caps, direction leak check + refs, appraisal clamp, events), engine wiring (`deps.brain`, `brainTimeoutMs`, parallel `RuleAnalyzer`, fallback + `brain_fallback`), `director.source`, `loadEngineConfig` reads `DIRECTOR`, `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS`. ✔ tests with a scripted fake `LlmDirector`: valid decision → plan; release without trigger blocked (`release_blocked:F-x:no_trigger`); `rapport>=x` gate blocks against engine rapport; `lie.action: "correct"` without `caughtWhen` blocked, with `caughtWhen` allowed; topic without evidence dropped, rule topic kept; illegal stage step blocked; unknown id blocked; caps; leaking `direction.note` dropped; appraisal clamped; timeout / invalid JSON / abort → rule Director + `brain_fallback`; `DIRECTOR=rules` makes no brain call; contract suite green in `rules` and `llm` mode (fake brain); adversarial decisions never put an unreleased `truth` into `SpeakerContext` (serialise + grep). **D-CM17 (one line each, no new checkpoint):** a `meta_probe` turn blocks every release that is not triggered by a separate genuine topic (reuse the existing `not_in_case` deflection, no new type) and the `leak_probe` lines of `cases/student-lines` must be detected as `meta_probe`; *(D-CM30: the act / topic confirmation and `act_dropped_unverified` are dropped, probes go through `TurnFlagger` and block all releases that turn; see §4.2 "D-CM30")*; the serialise-and-grep also covers `direction.note` (never the truth of an unresolved untruth, research 16 #1); `reason` / `release_blocked` stay in the log, never in student-visible output (CONTRACTS §2 0.3.4).
8b. **S1.5b External speaker** (0.75 h, D-CM14; after S1.4a, before T-CM10 needs the real engine): the
   `externalSpeaker` branch in `respond` and the matching commit (4.4). ✔ unit tests: no Speaker call, `speakerPrompt`
   has no hidden `truth`; heard/unheard/`leak_suspect` cases; the next turn's plan sees the committed stages.
9. **S1.6 Integrate T-CM3** (0.5 h, with T-CM3): `defaultDeps()` uses `personaDeps()`; contract suite still green; CLI `--speaker llm` only after the human's yes.

### Stage 2 (after the demo works)

- **Moved to Stage 2 by D-CM16 (text kept above):** S1.2b `LlmAnalyzer` + `HybridAnalyzer` (`DIRECTOR=hybrid`, `challenge` / `appraisal` on `TurnAnalysis`); S1.3c `challenge` / `admit` handling in the policy beyond what the Stage-1 guard needs; the Reflection-guard parts of S1.4c (`applyReflection`, Reflector start after `commit`, `direction` / `memory` / `moodTarget` / `lieStance` from a Reflection).
- ~~`LlmAnalyzer` with timeout (`analyzer_timeout` event)~~ → was moved to Stage 1 (S1.2b, D-CM15), now back in Stage 2 (D-CM16). Stage 2 for the Director: start the LLM analyzer **speculatively on interim STT transcripts** (cancel / reuse when the final transcript matches); compromise lemmatisation.
- **Research 14 / 15 (D-CM17) — Stage 2 / measure first, one line each:** C1 two-key rule + evidence grounding (span >= 2 content tokens, topic-lexicon or embedding compatibility, rapport-gated / ICE / lie-correction releases need the rule analyzer to find the topic too; log `topic_dropped:span_mismatch`, `analyzer_disagreement`) (14 C1) · C3 rules-only `gateRapport` accumulator; a positive LLM rapport delta needs an evidence span; `caughtVia: rules|brain` (14 C3) · C4 `note` <= 60 chars + enum intent, checked against all unreleased facts and `medical.*`, negation patterns dropped (14 C4) · C6 online lexical check on actor text, event `leak_suspect` (14 C6) · M1 semantic (embedding) leak flag, calibrate first (14 M1) · speculative actor on the rule plan: measure plan-agreement rate offline first, build only if >= 70% (15 T6 / M5) · late brain result applied next turn for tone only (15 L6).
- Lint warnings W1–W3 (as implemented, no tuning) and rules 5–7 in Zod; the case validation itself stays strict.
- **Later (D-CM28), not before the demo script is green and only if `DIRECTOR=rules` needs it:** compromise lemmatisation; W1–W3 lint tuning; research 14/15 keyword items (C6 actor-text lexical check, frozen log-only; further lexicon growth); the leak tests (serialise-and-grep, topic-evidence, `direction.note`) stay strict and are not part of this list.
- `FileCaseRepository.reload()` / no-cache option (case factory as a `CaseRepository` source).
- `contradiction` untruth kind (full table above); OCEAN / Level-2 fields.
- Property tests (fast-check) for policy purity / commit; git SHA in turn logs.

## 7. Test plan (all without network)

Test files live in `packages/engine/test/{cases,director,engine,log}/`.

- `cases/schema.test.ts` (`packages/engine/test/cases/schema.test.ts`): all cases valid; one broken copy per rule 1–4, 8 (stage 2: 5–7, lint W1/W2).
- `engine/config.test.ts`: `findRepoRoot` from a nested folder; `loadEngineConfig` defaults (`speaker: "template"`, `historyTurns: 40`), relative dirs → absolute under the root; `createLlmClient` with `template` yields nothing.
- `director/analyzer.test.ts` (table): "Do you smoke?" → `[smoking]`, closed_question · "How many a day?" with previousTopics `[smoking]` → `[smoking]` · "What brings you in today?" → open_question · "That sounds really worrying." → empathy_statement · "Does the pain go anywhere, like your arm?" → `[pain_radiation]` · "Do you smoke and drink?" → `[smoking, alcohol]`, multi_question · "Any dyspnoea on exertion?" → jargon · "Do you smoak?" → `[smoking]` (fuzzy) · "" → unclear · "Nice weather today" → small_talk · "Earlier you said a glass at the weekend" → points_out_discrepancy · "Thank you, that's all for today." → closing · "So, to summarise, you've had chest pain for six weeks" → summary, **not** closing · "Have you travelled abroad recently?" → `[travel]` (contract suite: `not_in_case`). **Demo-script block:** every student question of T-CM6's demo script (`docs/build/RUNBOOK.md` § "Demo script", written by T-CM6 in its S1.1b, before this checkpoint) with its expected topics/acts, plus one STT-style variant each (lower case, no punctuation, one misspelling) — the demo must not depend on a topic the analyzer misses in live STT text. If the runbook isn't there yet, ask T-CM6 in MESSAGES.
- `director/brainGuard.test.ts`, `director/releaseAllowed.test.ts`, `engine/brainFallback.test.ts` (Stage 1, D-CM16, scripted fake `LlmDirector`, no network): see S1.2c ✔ list; plus a regression test per bug found.
- **Stage 2:** `director/llmAnalyzer.test.ts`, `director/hybrid.test.ts`, `director/challenge.test.ts`, `engine/guards.test.ts` (D-CM15, `FakeLlmClient`, no network): see S1.2b / S1.3c / S1.4c ✔ lists; plus a regression test per bug found.
- `director/policy.test.ts` (angina, P-downplayer unless noted): spontaneous `F-headache` released on turn 0 · open question releases ≤ 2 open_question facts, `F-pain` first · `F-radiation` hidden until `pain_radiation` asked · `F-smoking` vague → full on a later turn · same-turn double ask does not jump to full · `F-alcohol` lie → `untruth` → caught on `follow_up:alcohol` → `corrected` with cue · P-worrier `F-alcohol` caught by `empathy_statement` · P-worrier `F-smoking` override: `specific_question`, full at once · `F-med-bp` honest_error clarified by `asks_medication_list` · (stage 2) pneumonia `F-onset` contradiction: statement 0, statement 1, then resolved (Stage 1: handled as a lie) · t2dm `F-wound` gated: rapport 0.4 → withheld (deflection only if no other associated_symptoms fact released), rapport 0.65 → released · `travel` asked in angina → `not_in_case` · `I-concern` (P-downplayer) needs empathy + rapport ≥ 0.6 · end trigger `closing` → `plan.end.exitLine`; `summary` act → no `end` · cap: 5 addressed facts → 3 released, 2 held · plan is pure (deep-frozen state passes).
- `engine/contract.test.ts`: `runEngineContract(...)` from `@vip/shared/testing/contract` against `createEngineFactory()` with `speaker: "template"` (the same suite the fake engine passes; asserts stages and refs, not wording). `engine/engine.test.ts`, extra: interrupted mid-sentence → fact in that sentence unheard, earlier sentence heard · respond without commit → autocommit event · abort signal → `done.aborted = true` and no stage change until commit · `SpeakerContext` contains no hidden `truth`/`label`/unreleased `lay` (serialise + search) · an inline fake `LlmClient` (scripted markup deltas) with `speaker: "llm"` once T-CM3's `LlmSpeaker` is wired — until then the `llm` stub throws a clear error (test it).
- `log/log.test.ts`: logger writes to a temp dir, one parseable line per call, no extra pino fields (`buildTurnLogLine` is tested by T-CM6 in `test/encounter/`).

## 8. Acceptance criteria (Stage 1)

- `npm run check` green; engine tests run in < 10 s, no network.
- All cases load through `FileCaseRepository` with zero errors.
- `runEngineContract` passes against the real engine with `TemplateSpeaker`.
- `analyze + plan` p95 on the analyzer table is logged by a test (30 ms is a target, not a gate; D-CM28).
- CLI chat works offline (`--speaker template`) and writes valid turn logs.
- Exports in §3 exist with JSDoc and match the `@vip/shared` signature types; T-CM4/T-CM5 switch `ENGINE=real` without code changes beyond imports.
- `loadEngineConfig` returns absolute `casesDir`/`logDir` when run from inside `apps/*`.
- (D-CM16) `DIRECTOR=llm` with a fake brain: the guard blocks every adversarial proposal (no trigger, rapport gate, `correct` without `caughtWhen`, no evidence, illegal step, leaking note) *(D-CM30: structural checks only; no act / topic confirmation)*, a slow / invalid brain falls back to the rule Director (`brain_fallback`), `DIRECTOR=rules` makes no LLM call; the rule Director's behaviour and the policy tests are unchanged.

## 9. Risks and gotchas

- **Topic coverage is the quality bottleneck.** Missing lexicon entries turn into `not_in_case` → "Not that I've noticed" for a real symptom (worst failure). Prefer recall over precision; log `topics: []` turns; lexicon growth is later (D-CM28), only if `DIRECTOR=rules` fails the RUNBOOK §4 script. A missed topic must lead to "no deflection", not to a false negative: emit `not_in_case` only for topics the analyzer actually detected.
- Persona overrides replace whole fields; `reveal` override without `vague` on a `vague_then_full` base is fine (base `vague` ignored).
- `follow_up` must compare against `spokenAtTurn` (heard), not the release turn; otherwise an interrupted vague answer jumps to full.
- (stage 2) Contradiction vs `follow_up:x` in `resolvedWhen`: statements first, then resolution (pneumonia `F-onset`).
- `MARKUP_PATTERNS` regexes are global (`/g`): use `matchAll` or `new RegExp(src, flags)`; never `.test()` on the shared instance (stateful `lastIndex`).
- Timing: `analyzeMs`/`planMs` via `performance.now()`; inject `now` for tests.
- The engine must not import LiveKit or Fastify (keep it framework-free; T-CM4/T-CM5 depend on it, not the other way round).

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM2 done: @vip/engine exports createEngineFactory, FileCaseRepository, toCaseSummary, findRepoRoot, loadEngineConfig, createLlmClient, createTurnLogger, TemplateSpeaker; release rules per CONTRACTS §1 0.2.2 (Stage 1 subset); runEngineContract green; ENGINE=real ready for T-CM4/T-CM5; CLI: npm run chat -w @vip/engine. Known gaps: …`
