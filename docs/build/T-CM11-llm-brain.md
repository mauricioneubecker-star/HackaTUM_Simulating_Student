# T-CM11 — LLM brain (Stage 1) + Reflector (Stage 2)

> Self-contained brief. **Stage 1 (D-CM16): the `LlmDirector`, the one brain LLM of the Stage-1 Director.** It is on the
> hot path but never blocks M4/M5: `DIRECTOR=rules` (was the default; `llm` since D-CM46) is the fallback and the demo works without this
> task. **Stage 2: the Reflector (slow brain, D-CM15)**, kept below unchanged apart from the notes marked D-CM16.
> Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 "Who decides what, when", §6 env vars, §9 extension
> points, §10), `coordination/DECISIONS.md` OD-5 / D-CM15 / **D-CM16**, `coordination/CONTRACTS.md` §1 "Release rules",
> §5 0.1.5, §3 0.2.4, `packages/shared/src/{runtime,turnlog,case}.ts` (`LlmDirector`, `BrainInput`, `BrainDecision`,
> `BrainTopic`, `LieAction`, `DirectorMode`, `EngineConfig.brainModel` / `brainTimeoutMs`, `EngineDeps.brain`),
> [T-CM2](T-CM2-engine-core.md) §4.2 (rule Director, **brain guard**), [T-CM3](T-CM3-persona-emotion-speaker.md) §4.4
> (how `direction` reaches the prompt), `docs/vip-design/research/13-architecture-vs-prior-work.md` (§1, §4 R2 / R4),
> `docs/vip-design/architecture.md` §0b row P1 / K7.
> Branch: `t-cm11-llm-brain` (was `t-cm11-reflector`) · Issue: [#15](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/15) (`T-CM11`; retitle the issue) · Area: `patient-engine` · Stage 1 (brain) + Stage 2 (Reflector).

## Stage 1 — LLM brain (`LlmDirector`, D-CM16)

### S1.1 Goal

Per student turn exactly **two LLMs: one brain, one actor.** The brain reads the whole case and the state and, in one
small structured-output call before the actor, **proposes**: what the student asked (topics with evidence, acts), which
facts / ICE items to release, deflections, what to do with a stated lie, how the turn moves mood and rapport, a short
stage direction, and whether the encounter ends. It never decides: the engine's **guard = hard case rules** (T-CM2)
allows or blocks every part, so nothing the brain proposes reaches the actor unchecked. Principle: the LLM
understands and proposes, deterministic rules decide what may be revealed.

```text
student text ─▶ brain.decide(BrainInput, signal)        one call, BRAIN_MODEL, ≤ BRAIN_TIMEOUT_MS (2500 since D-CM39 / #80; was 1200 per D-CM17)
                  ├─ BrainDecision ─▶ guard (T-CM2: topic evidence, case-rule predicate, caps, leak check, clamp) ─▶ TurnPlan ─▶ actor
                  └─ timeout / invalid JSON ─▶ rule Director (RuleAnalyzer + rule policy) for this turn, event "brain_fallback"
```

### S1.2 Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/brain/` (`createBrain`, prompt builder, zod `BrainDecisionSchema`, `parseBrainDecision`; Stage 2: `createReflector`) | `packages/engine/src/{director,engine,cases,log}/` (T-CM2: the **guard**, the rule policy and its "is this release allowed now?" predicate, wiring, rule Director) |
| `packages/engine/test/brain/` | `packages/engine/src/{persona,affect,speaker,llm}/` (T-CM3: `AffectModel`, prompts, `FakeLlmClient`) |
| Shared touchpoints (announce in MESSAGES): one export line in `packages/engine/src/index.ts`, one line in `defaultDeps()` (`brain`) — T-CM2 owns both files | `apps/*`, `cases/*.json`, `packages/shared/src` (additive only, D-CM9; the types already exist) |

### S1.3 Interfaces

**Implements** (`packages/shared/src/runtime.ts`, §5 0.1.5): `LlmDirector` — `decide(input: BrainInput, signal: AbortSignal): Promise<BrainDecision>`.

```ts
// src/brain/index.ts
export function createBrain(caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient): LlmDirector; // = EngineDeps["brain"]
export function buildBrainMessages(input: BrainInput): LlmRequest["messages"];                       // pure, tested, snapshot
export const BrainDecisionSchema: z.ZodType<BrainDecision>;                                           // zod, strict
export function parseBrainDecision(raw: string, caseFile: MvpCaseFile): BrainDecision;               // throws on invalid JSON
```

**Consumes:** `LlmClient` (built only by `createLlmClient`; model `EngineConfig.brainModel` / env `BRAIN_MODEL`).
**Produces:** `BrainDecision` (see `runtime.ts` §5c). Wired by T-CM2 into `EngineDeps.brain` (`defaultDeps()`), used only
with `EngineConfig.director === "llm"`.

### S1.4 Behaviour spec

- **Input** (`BrainInput`): the full validated case (truth, all facts with triggers and `reveal`, untruths with
  `caughtWhen`, persona, ICE), persona id, `SessionState` before the turn (fact / ICE stages = what the student has
  *heard*, rapport, affect), the heard dialogue (last `historyTurns`), the student utterance, the turn number. The brain
  may know everything; nothing of it is forwarded to the actor.
- **Output** (`BrainDecision`, zod-validated): `analysis {topics: [{topic, evidence}], acts}` — `evidence` is a quoted
  span of the utterance for every topic (research 13 R2; the guard drops topics whose span is not in the utterance).
  **D-CM30: topics and `acts` that pass are trusted as stated** (no rule-analyzer confirmation of acts, no keyword confirmation of topics, no `act_dropped_unverified`); the guard checks structure only (ids, stage steps, caps incl. max 2 open-question picks and max 1 ICE, `caughtWhen` on your topics / acts, evidence substring, end via `endTriggers`). So emit the acts you mean (`empathy_statement`, `closing`, `asks_medication_list` …) and `meta_probe` for probes: a `meta_probe` act blocks all releases that turn, like a flag from the separate `TurnFlagger` ([T-CM2](T-CM2-engine-core.md) §4.2, #46);
  `releases [{factId, toStage}]`, `iceReleases`, `deflections`, ~~`lie? {factId, action: state | maintain | correct}`~~
  (**removed in #104 / D-CM69**: never applied; a stray `lie` key is ignored by the parser; `corrected` needs `caughtWhen`, evaluated on your topics and acts since D-CM30; a bare doubt is `closed_question`, never empathy / reassurance, and `points_out_discrepancy` needs a stated conflict, D-CM70),
  `appraisal? {deltas, reason}`, `direction? {intent, note}` (≤ 120 chars, plain words), `end?`, `reason` (log / tutor only).
- **Small and fast:** ids, enums and short strings only; a small fast model with **`reasoning: "none"` on every call (D-CM17; `LlmRequest.reasoning`, research 15 L1)**, `temperature` low, `maxTokens`
  ~300; JSON only (openai SDK structured outputs with the zod schema; check `docs/reference-links.md` for the pinned
  `openai` 6.49.0 docs, add any new URL there). The actor waits for the full JSON, so every extra token costs hot-path time.
- **Prompt rules** (asked for **and** enforced by the guard; the prompt alone is never the protection): release only what
  the student's question addresses and the case triggers allow; never reveal an unreleased fact in `direction.note`; a
  stated lie is maintained unless the student's question satisfies its `caughtWhen`; do not invent symptoms, drugs,
  results or diagnoses; quote evidence for every topic. **D-CM18:** the prompt also gets the persona's disclosure style
  (`disclosurePolicy`, behaviour style, mood, rapport) and the case's topic triggers as **hints**; per release the brain
  outputs `addressedBy` (`direct` / `follow_up` / `open_question` / `volunteered`) + `evidence` (a quote; empty only for
  `volunteered`). Teaching points (`key`, `untruth`, `rapport>=x`) are never volunteered; other facts may be, per persona.
- **Abort / failure:** the engine passes a signal that fires on `BRAIN_TIMEOUT_MS`, a new student turn or session end;
  stop the request. Invalid JSON, schema violation, timeout, API error → `decide` rejects; the engine runs the rule
  Director for this turn (event `brain_fallback`). Never retry on the turn path.
- **Only the `LlmClient`:** no `openai` import in `src/brain/` (build messages, parse text), so tests use `FakeLlmClient`.
- **Stable prefix first** (case + persona + rules + schema), turn data (state, last turns, utterance) last, for prompt caching.
- Idempotent and stateless; the engine owns session state.
- **Latency:** the brain call is on the hot path and the actor waits for its full JSON: ~~roughly +0.4–0.8 s per turn (unverified; research 05 / 13)~~ **research 15 (D-CM17): +1.0–1.5 s in series (p50 ~3.0 s vs ~1.9 s rules), ~2.2–2.5 s with the cuts below; targets p50 <= 2.5 s with the brain (H-10); `BRAIN_TIMEOUT_MS` default 1200 (a brain slower than ~1 s costs more than the fallback)** on top of the rule path. Keep the JSON small (`evidence` <= 6 words, target <= ~80 output tokens). The one approved probe (T-CM3 S1.7, below) decides
  the model and the final timeout. Stage 2 options: hybrid fast path (README §2, D-CM15),
  speculative start on interim transcripts.

### S1.5 Libraries

All installed, no new package: `zod` 4.6.7 (`z.toJSONSchema` for the structured-output format), `openai` 6.49.0 only
through T-CM3's `LlmClient` / `createLlmClient`. Check `docs/reference-links.md` first; record new doc URLs there.

### S1.6 Plan (each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

0. **S1.0 Planning + claim** (≤ 0.25 h): confirm the shared types (§5 0.1.5) and T-CM2's guard checkpoint; write the
   fine-grained plan (files, signatures, tests first, library check, risks) as an issue comment; get your human's OK.
1. **S1.1 Schema + parser** (1 h): `BrainDecisionSchema`, `parseBrainDecision` (strips code fences, rejects unknown keys
   and bad enums, truncates `direction.note` to 120, drops unknown fact / ICE ids and unknown topics). ✔ table tests:
   valid, invalid JSON, wrong enum, missing `evidence`, over-long note, unknown fact id.
2. **S1.2 Prompt** (1 h): `buildBrainMessages` (stable prefix, turn data last; full case + state + heard history).
   ✔ **snapshot test**; stable prefix identical across turns; contains the case `truth` (the brain may know it) and the
   rules above (evidence, maintain, never name an unreleased fact in `note`); no `LlmRequest` field other than model / messages / limits.
3. **S1.3 `createBrain`** (1 h): LLM call via `LlmClient` with `brainModel`, abort, parse. ✔ with `FakeLlmClient`: valid →
   `BrainDecision`; invalid JSON → rejects; abort stops the request; no network.
4. **S1.4 Engine integration check** (1 h, with T-CM2's guard checkpoint): `defaultDeps()` gets `brain`; the engine runs
   the real `createBrain` against a scripted fake. ✔ a valid decision becomes the `TurnPlan` through the guard; a leaking
   `direction.note` is dropped; a release without a fired trigger is blocked (`release_blocked:<id>:<rule>`); a slow
   or invalid brain → rule Director + `brain_fallback`; `DIRECTOR=rules` never calls the brain; contract suite green in `llm` mode with fakes.
4b. **S1.4b Brain timing hook** (0.25 h, with T-CM2 S1.4d): `createBrain` itself stays pure; the engine measures `brainMs` around `decide` (README §9 "Latency tracking"). Add to `createBrain` only what the engine cannot see: if the `LlmClient` reports it, a first-token time of the brain call is surfaced in the decision metadata for the log (optional, ignore if not available). ✔ a fake brain with a scripted delay shows up as `latency.brainMs` ≈ delay in the Encounter log line; `npm run check` green. Planning step first (README §8).
5. **S1.5 Latency + scenario probe** (**D-CM17: the model-latency part is the one approved run <= $3 of T-CM3 S1.7, `scripts/latency-probe/`; do not run a second probe; the 10-turn scenario below only after a further human yes**) (1 h, **paid: only after the human's yes**, est. a few cents for ~10 calls per
   candidate model, < $0.30 for the scenario): first-token and total time for the JSON per `BRAIN_MODEL` candidate,
   then a 10-turn chat on angina / P-downplayer with `DIRECTOR=llm`; read the turn log for fallbacks, blocked releases and
   latency (`npm run latency`: `brainMs` p50/p95/max, `brain_fallback` count; paste the run into `docs/build/latency-baseline.md`, R5). ✔ findings posted on the issue; propose `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS` and whether `DIRECTOR=llm` becomes
   the demo default (README §10).

**D-CM21 (replay):** under `LLM_MODE=replay` the brain call is answered by `ReplayLlmClient` (T-CM3): a `BrainDecision` derived from the labelled `cases/student-lines/*.lines.json` (text match → topics, acts, `mayTrigger`; unknown line → rule analyzer, event `replay_miss`). Prompt building, parsing and the guard still run for real, so keep `createBrain` free of any direct provider call.

### S1.7 Test plan (no network; `FakeLlmClient` from T-CM3, or an inline fake until it lands)

Files in `packages/engine/test/brain/`:

- `schema.test.ts`: valid / invalid decisions (S1.1 ✔ list).
- `prompt.test.ts`: snapshot; stable prefix; the evidence / maintain / unreleased-fact rules present.
- `brain.test.ts`: fake LLM returns JSON → `BrainDecision`; garbage → rejects; abort stops a slow fake; never a network call.
- `integration.test.ts` (with T-CM2's engine): see S1.4 ✔; a regression test per bug found.
- Live (`VIP_LIVE`, human yes): one smoke call; asserts only that the JSON parses.

### S1.8 Acceptance criteria (Stage 1)

- `npm run check` green; no paid calls in default tests.
- `createBrain` matches `EngineDeps["brain"]`; JSDoc on every function.
- With a never-resolving fake brain the turn still completes via the rule Director after `brainTimeoutMs`
  (`brain_fallback` in the turn log).
- Nothing outside `BrainDecision` reaches the engine; the guard (T-CM2) is tested against adversarial fake decisions
  (release without trigger, illegal stage step, `correct` without `caughtWhen`, topic without evidence, `note` naming an
  unreleased fact, unknown ids). *D-CM30: "topic without evidence" stays; adversarial acts / topics without rule support are no longer blocked.*
- `DIRECTOR=rules` (default): identical behaviour to before this task.

### S1.9 Risks

- **Hot-path latency** (~~+0.4–0.8 s~~ +1.0–1.5 s in series per research 15, unverified): small model, small JSON, probe first; `DIRECTOR=rules` is the escape hatch.
- **Over-eager releases / early lie collapse** (LLM agreeableness, research 13 #19 / #25): the guard, evidence span and
  `maintain` default are the protection; read transcripts. *D-CM30: the brain's acts and topics are now trusted (no rule confirmation), so an unearned release or caught lie is an accepted risk; watch the `flag:<kind>` events and the turn log.*
- **A `note` that leaks by paraphrase:** keyword / lay-wording matcher only; short notes, intent-first; extend with an
  LLM check only if the eval (T-CM7) shows leaks.
- **Cost / rate limits:** one call per turn; abort superseded calls; cap `maxTokens`.

### S1.10 When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM11 Stage 1 done: createBrain in @vip/engine (src/brain/), wired into defaultDeps(); DIRECTOR=llm = brain + hard case rules, rule fallback; measured: brain p50 <ms>, fallback rate <x>%, blocked-release rate <x>%; proposed BRAIN_MODEL=<model>, BRAIN_TIMEOUT_MS=<ms>. Known gaps: …`

### Stage 2 / measure first from research 14, 15, 16 (D-CM17, one line each)

- **Need-to-know `BrainCaseView` (14 C2) — Stage-2 option, rejected for Stage 1 by D-CM17 (human decision: the brain keeps the full case).** Rationale for the option: the brain reads untrusted student text and the secrets in one context; releases are decided by deterministic topic triggers, so the brain needs no `truth` / unreleased `lay` / `vague` text or `medical.*`, and a leaked `note` could then carry at most a topic name. Risk that decided against it for now: the brain loses the fuzzy mapping from a vague question to a fact. Revisit only if M2 (brain with view vs full case, release precision / recall on the gold set; keep the view unless legitimate-release recall drops > ~3 points) or the leak probes (T-CM7) show the guards are not enough; breaking change to `BrainInput.caseFile`, ask CM. CaMeL-style analyzer / brain split (14 S2-4) only if that is not enough. The Stage-1 compensation is in the guard: `meta_probe` act, grounded evidence, `note` check (T-CM2).
- `direction.note` on vs off, 2 raters (14 M3); drop it if no gain. Semantic (embedding) flag on `note` (14 M1).
- Brain JSON field order `analysis, releases, iceReleases, deflections, lie, direction, end` first, `appraisal` last, `reason` log-only; `createBrain` resolves on the last needed closed key and aborts the stream (partial-JSON parse), no interface change; guard accepts a decision without `appraisal` / `reason` (15 L2 / T4 / T5).
- Brain candidates and fast mode (`serviceTier: "fast"`), trimmed schema: decided by the one probe (15 M1). Warm HTTP connection + prompt-cache warm-up at session start / when the student starts speaking; log `cached_tokens` (15 L3 / T3 / T10). Keep the stable prefix first (already above).
- Speculative actor start on the rule plan (hold the first sentence until the guarded brain plan is known): **measure the plan-agreement rate offline first** (>= 70% build, < 50% skip, 15 M5 / T6); brain on interim transcripts + idempotent `llmNode` (15 T7); late brain result for the next turn (tone only, never releases) (15 L6); hybrid fast path only if first-key p50 > 1 s on every candidate; self-hosted tiny brain only if hosted first-key p50 stays > 0.8 s.
- Entailment lint per case ("which hidden facts can be inferred from the released wording alone?", 14 M4, with CM).

---

## Stage 2 — Reflector (slow brain, D-CM15; moved to Stage 2 by D-CM16, text kept)

> **Stage 2 target shape (research 14 §4, D-CM17; not typed yet, `ReflectInput` / `Reflection` JSDoc points here):** blind `ReflectInput` = persona (Speaker-side fields), turn, rapport, affect, heard history, released wording (`factsSaid` / `iceSaid`), already-stated untruths as metadata only (`factId`, `kind`, `stated`, stage, optional enum `motive`, `heardAtTurn`), earlier improvised `memory` items; no `caseFile`, no `truth`, no unreleased fact. `Reflection` = enums and ids only (`moodTarget` clamped, `stageDirection {intent, refs}` without `note`, `lieStance` only for listed untruths) plus <= 3 `memory` items `{category: pet | person_name | place | workplace_detail | hobby | routine | object, text <= 40 chars}` with lexicon check against all medical `QuestionTopic` terms and unreleased-fact keywords (semantic flag as backstop, 14 M1). Guard tests (S1.4c): serialised `ReflectInput` contains no unreleased `truth` / `lay` / `vague` / diagnosis string (grep per case and persona); `lieStance` ids not in `untruths` dropped. Also forbidden in `memory`: the truth of an unresolved untruth (16 #1). Skip the two-model split (14 option D).

> **Added by D-CM16 (research 13 R1, applies to everything below):** the Reflector sees only **Speaker-visible data plus
> lie metadata** (what `SpeakerContext` has, the dialogue, and per untruth: fact id, `stated`, which triggers exist), not
> `caseFile` with `truth` and not demographics: "it can't leak what it doesn't see", keyword guards miss paraphrase.
> Therefore `ReflectInput` is narrowed when this is built (the current type still carries `caseFile`; changing it is a
> breaking change to a type nobody implements yet, so ask CM first, D-CM9). Where the text below says "the brain may know
> everything / sees the full case / contains the case `truth`" it is **superseded by D-CM16 R1 (kept)**: that now holds only
> for the Stage-1 `LlmDirector` (§S1). Stage 1 ships `intent` only and no free-text `note` here; allow `memory` entries only
> after the analyzer lexicon finds no medical `QuestionTopic` in them. Default `lieStance` is `maintain`; `admit` counts
> only with `challenge.strength === "confront"` or when a case `caughtWhen` trigger also fires, and the turn log records
> `caughtVia` (R4).

> *(Original D-CM15 header, kept.)* Self-contained brief. **Was Stage 1, after M2, never blocks M4/M5; now Stage 2 (D-CM16):** `DIRECTOR=rules` (the default) is the fallback and
> the demo works without this task. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 "Who decides what,
> when", §6 env vars, §9 extension points), `coordination/DECISIONS.md` OD-5 / **D-CM15**, `coordination/CONTRACTS.md`
> §5 0.1.4 (hybrid Director), §3 0.2.3, `packages/shared/src/{runtime,turnlog,case}.ts` (`Reflector`, `ReflectInput`,
> `Reflection`, `StageDirection`, `LieStance`, `DirectorMode`, `SpeakerContext` v0.3.1),
> [T-CM2](T-CM2-engine-core.md) §4.2 (HybridAnalyzer, engine guards) and §4.4 (when the engine starts / applies the
> Reflector), [T-CM3](T-CM3-persona-emotion-speaker.md) §4.4 (how `direction` / `memory` reach the prompt),
> `docs/vip-design/architecture.md` §0b row P1 / K7.
> Branch: `t-cm11-reflector` · Issue: [#15](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/15) (`T-CM11`) · Area: `patient-engine` · Stage 1.

### 1. Goal

The Director's "slow brain": a bigger LLM that reflects **between turns** on the whole conversation and the full case
and proposes how the patient should *play* the next turn — mood drift, a stage direction, a stance towards its own lie,
and small improvised details to remember (the dog's name). It never decides what is revealed and is never waited for.

Principle (D-CM15): **the LLM understands and proposes; deterministic rules decide what may be revealed and guard
everything that reaches the actor.** The Reflector may know everything (it sees the case), but its output is restricted
to case ids, enums and short guarded texts; the guards live in the engine (T-CM2 S1.4c), not here.

```text
commit(turn n) ──▶ engine starts reflector.reflect(input, signal)   fire-and-forget, REFLECTOR_MODEL
respond(turn n+1) ─▶ is the Reflection settled? yes → applyReflection (guards) → SpeakerContext.direction / memory,
                                                      moodTarget → affect, lieStance → policy cue
                                          no  → skipped, event "reflection_skipped" (never waited for, +0 ms)
```

### 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/brain/` (`createReflector`, prompt builder, zod schema, `parseReflection`) | `packages/engine/src/{director,engine,cases,log}/` (T-CM2: guards `applyReflection`, wiring, policy, `HybridAnalyzer`) |
| `packages/engine/test/brain/` | `packages/engine/src/{persona,affect,speaker,llm}/` (T-CM3: `AffectModel`, prompts, `FakeLlmClient`) |
| Shared touchpoints (announce in MESSAGES): one export line in `packages/engine/src/index.ts`, one line in `defaultDeps()` (`reflector`) — T-CM2 owns both files | `apps/*`, `cases/*.json`, `packages/shared/src` (additive only, D-CM9; the types already exist) |

### 3. Interfaces

**Implements** (`packages/shared/src/runtime.ts`, §5 0.1.4): `Reflector` — `reflect(input: ReflectInput, signal: AbortSignal): Promise<Reflection>`.

```ts
// src/brain/index.ts
export function createReflector(caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient): Reflector; // = EngineDeps["reflector"]
export function buildReflectorMessages(input: ReflectInput): LlmRequest["messages"];                    // pure, tested
export const ReflectionSchema: z.ZodType<Reflection>;                                                   // zod, strict
export function parseReflection(raw: string, caseFile: MvpCaseFile): Reflection;                        // throws on invalid JSON
```

**Consumes:** `LlmClient` (built only by `createLlmClient`; model `EngineConfig.reflectorModel` / env `REFLECTOR_MODEL`),
`ReflectInput {caseFile, personaId, state, history, turn}`. **Produces:** `Reflection {moodTarget?, stageDirection?,
lieStance?, memory?}`. Wired by T-CM2 into `EngineDeps.reflector` (`defaultDeps()`), active only with
`EngineConfig.director === "hybrid"`.

### 4. Behaviour spec

### 4.1 Input (what the brain sees)

The full case (truth, all facts, untruths, persona, ICE), `SessionState` after the committed turn (fact stages incl.
what was already heard, rapport, affect), and the last `historyTurns` dialogue turns. No tools, no browsing. The prompt
states the actor's constraints: lay language, closed world, short answers.

### 4.2 Output (structured JSON, zod-validated)

| Field | Meaning | Restricted to |
|---|---|---|
| `moodTarget?` | affect dimensions the patient drifts towards (`anxiety`, `irritation`, `sadness`, `pain`, `embarrassment`, 0–1) | numbers in 0–1; the engine clamps to ±0.2 per turn per dimension |
| `stageDirection?` | `intent` ∈ `open_up` \| `deflect` \| `minimise` \| `worry` \| `irritated` \| `joke` \| `hesitate` \| `neutral`; `note` ≤ 120 chars; `refs` = fact / ICE ids | enum, short text, ids of **already released** items |
| `lieStance?` | per fact id: `maintain` \| `waver` \| `admit` | fact ids that have a case `untruth` |
| `memory?` | improvised **non-medical** details to keep consistent ("dog is called Max, 6 years old") | short strings, no medical content |

Prompt rules: "never name an unreleased fact in `note` or `memory`; a stance of `admit` does not reveal anything, the
student must still ask; do not invent symptoms, drugs, results or diagnoses". These are asked for in the prompt **and**
enforced by the engine guards — the prompt alone is never the protection.

### 4.3 Behaviour

- **One call per committed turn**, `temperature` low (~0.4), `maxTokens` ~300; JSON only (openai SDK structured outputs
  with the zod schema; check `docs/reference-links.md` for the pinned `openai` 6.49.0 docs, add any new URL there).
- **Abort:** the engine passes a signal that fires on session end or when a newer reflection supersedes this one; stop
  the request.
- **Failure is silent:** invalid JSON, schema violation, timeout, API error → `reflect` rejects (the engine logs
  `reflection_failed` and ignores it). Never retry on the turn path; one retry in the background at most.
- **Only the `LlmClient`:** no `openai` import in `src/brain/` (build nothing but messages and parse the text), so tests
  use `FakeLlmClient`.
- **Stable prefix first** (case + persona + rules), turn data (state, last turns) last, for prompt caching.
- Idempotent and stateless: no state kept between calls (the engine owns the session state and the accumulated memory).

### 4.4 Latency and cost

Off the hot path: adds 0 ms to a turn. One call per turn with a bigger model: log token usage per call (Stage 1: engine debug log; a `TurnLogLine.tokens` field would be an additive §3 change)
and estimate cost per session before any live run (CLAUDE.md §4 budget).

### 5. Libraries

All installed, no new package: `zod` 4.6.7 (schema; `z.toJSONSchema` for the structured-output format), `openai`
6.49.0 only through T-CM3's `LlmClient` / `createLlmClient`. Check `docs/reference-links.md` first; record new doc URLs there.

### 6. Plan (each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

0. **S1.0 Planning + claim** (≤ 0.25 h): confirm after M2 (real engine in the CLI) and after T-CM2 S1.4c has the engine
   hook; write the fine-grained plan (files, signatures, tests first, library check, risks) as an issue comment.
1. **S1.1 Schema + parser** (1 h): `ReflectionSchema`, `parseReflection` (strips code fences, rejects unknown keys and
   bad enums, truncates `note` to 120, drops `lieStance` ids without an `untruth`, ignores `moodTarget` values outside
   0–1). ✔ table tests: valid, invalid JSON, wrong enum, over-long note, unknown fact id.
2. **S1.2 Prompt** (1 h): `buildReflectorMessages` (stable prefix, turn data last; includes the full case and the actor
   constraints). ✔ snapshot test; stable prefix identical across turns; contains the case `truth` (the brain may know it)
   and the rule "never name an unreleased fact".
3. **S1.3 `createReflector`** (1 h): LLM call via `LlmClient` with `reflectorModel`, abort, parse. ✔ with `FakeLlmClient`:
   valid → `Reflection`; invalid JSON → rejects; abort stops the request; no network.
4. **S1.4 Engine integration check** (1 h, with T-CM2 S1.4c): `defaultDeps()` gets `reflector`; engine hook runs against
   the real `createReflector` with a scripted fake. ✔ a ready reflection shows up as `direction` in the next
   `SpeakerContext`; a slow one is skipped (`reflection_skipped`) and `respond` is not delayed; a leaking `note` is
   dropped by the guard; `DIRECTOR=rules` never calls the Reflector; contract suite green in `hybrid` with fakes.
5. **S1.5 Scenario check** (1 h, **paid: only after the human's yes**, est. < $0.30): 10-turn chat on angina / P-downplayer
   with `DIRECTOR=hybrid`, real `REFLECTOR_MODEL`; read the turn log for `direction` quality, drops and latency. ✔ findings
   posted on the issue; propose the `REFLECTOR_MODEL` default in MESSAGES.

### 7. Test plan (no network; `FakeLlmClient` from T-CM3, or an inline fake until it lands)

Files in `packages/engine/test/brain/`:

- `schema.test.ts`: valid / invalid Reflection (see S1.1); `note` ≤ 120 chars; `lieStance` ids without `untruth` dropped.
- `prompt.test.ts`: snapshot; stable prefix; the unreleased-fact rule present; no `LlmRequest` field other than model / messages / limits.
- `reflector.test.ts`: fake LLM returns JSON → `Reflection`; garbage → rejects; abort signal stops a slow fake; never a network call.
- `integration.test.ts` (with T-CM2's engine): ready reflection applied once, skipped when slow, failure ignored, `director: "rules"` unaffected, a regression test per bug found.
- Live (`VIP_LIVE`, human yes): one smoke call; asserts only that the JSON parses.

### 8. Acceptance criteria

- `npm run check` green; no paid calls in default tests.
- `createReflector` matches `EngineDeps["reflector"]`; JSDoc on every function.
- With a never-resolving fake Reflector, `respond` latency is unchanged (+0 ms) and the turn log has `reflection_skipped`.
- Nothing outside `Reflection` reaches the engine; leak guards (T-CM2) are tested against adversarial fake outputs
  (a `note` / `memory` naming an unreleased fact, a ref to a hidden fact, `lieStance` for a non-lie).
- `DIRECTOR=rules` (default): identical behaviour to before this task.

### 9. Risks

- **The actor may over-read the direction** (acts too much, or hints at hidden facts by tone): keep `note` short,
  guard it, read transcripts; `DIRECTOR=rules` is the escape hatch.
- **A leaking `note` that the matcher misses** (paraphrase, synonym): the matcher only knows case keywords and lay
  wording. Mitigation: prompt rule, short notes, `refs` restricted to released items; extend with an LLM check only if
  the eval (T-CM7) shows leaks.
- **Stale advice:** the Reflection applies one turn late and the situation may have changed. Applied only to the next
  turn; never carried over.
- **Cost / rate limits:** one bigger-model call per turn; abort superseded calls; cap `maxTokens`.
- **Memory bloat:** the engine caps accumulated `memory` (T-CM2; suggest ≤ 12 items); never contradict earlier memory.

### 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM11 done: createReflector in @vip/engine (src/brain/), wired into defaultDeps(); DIRECTOR=hybrid applies Reflection guarded (direction/memory/mood/lieStance), never waited for; measured: reflect p50 <ms>, applied-in-time rate <x>%; proposed REFLECTOR_MODEL=<model>. Known gaps: …`
