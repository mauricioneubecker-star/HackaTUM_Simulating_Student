# T-CM11 — Reflector (slow brain of the hybrid Director)

> Self-contained brief. **Stage 1, after M2, never blocks M4/M5:** `DIRECTOR=rules` (the default) is the fallback and
> the demo works without this task. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 "Who decides what,
> when", §6 env vars, §9 extension points), `coordination/DECISIONS.md` OD-5 / **D-CM15**, `coordination/CONTRACTS.md`
> §5 0.1.4 (hybrid Director), §3 0.2.3, `packages/shared/src/{runtime,turnlog,case}.ts` (`Reflector`, `ReflectInput`,
> `Reflection`, `StageDirection`, `LieStance`, `DirectorMode`, `SpeakerContext` v0.3.1),
> [T-CM2](T-CM2-engine-core.md) §4.2 (HybridAnalyzer, engine guards) and §4.4 (when the engine starts / applies the
> Reflector), [T-CM3](T-CM3-persona-emotion-speaker.md) §4.4 (how `direction` / `memory` reach the prompt),
> `docs/vip-design/architecture.md` §0b row P1 / K7.
> Branch: `t-cm11-reflector` · Issue: [#15](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/15) (`T-CM11`) · Area: `patient-engine` · Stage 1.

## 1. Goal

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

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/brain/` (`createReflector`, prompt builder, zod schema, `parseReflection`) | `packages/engine/src/{director,engine,cases,log}/` (T-CM2: guards `applyReflection`, wiring, policy, `HybridAnalyzer`) |
| `packages/engine/test/brain/` | `packages/engine/src/{persona,affect,speaker,llm}/` (T-CM3: `AffectModel`, prompts, `FakeLlmClient`) |
| Shared touchpoints (announce in MESSAGES): one export line in `packages/engine/src/index.ts`, one line in `defaultDeps()` (`reflector`) — T-CM2 owns both files | `apps/*`, `cases/*.json`, `packages/shared/src` (additive only, D-CM9; the types already exist) |

## 3. Interfaces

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

## 4. Behaviour spec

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

## 5. Libraries

All installed, no new package: `zod` 4.6.7 (schema; `z.toJSONSchema` for the structured-output format), `openai`
6.49.0 only through T-CM3's `LlmClient` / `createLlmClient`. Check `docs/reference-links.md` first; record new doc URLs there.

## 6. Plan (each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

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

## 7. Test plan (no network; `FakeLlmClient` from T-CM3, or an inline fake until it lands)

Files in `packages/engine/test/brain/`:

- `schema.test.ts`: valid / invalid Reflection (see S1.1); `note` ≤ 120 chars; `lieStance` ids without `untruth` dropped.
- `prompt.test.ts`: snapshot; stable prefix; the unreleased-fact rule present; no `LlmRequest` field other than model / messages / limits.
- `reflector.test.ts`: fake LLM returns JSON → `Reflection`; garbage → rejects; abort signal stops a slow fake; never a network call.
- `integration.test.ts` (with T-CM2's engine): ready reflection applied once, skipped when slow, failure ignored, `director: "rules"` unaffected, a regression test per bug found.
- Live (`VIP_LIVE`, human yes): one smoke call; asserts only that the JSON parses.

## 8. Acceptance criteria

- `npm run check` green; no paid calls in default tests.
- `createReflector` matches `EngineDeps["reflector"]`; JSDoc on every function.
- With a never-resolving fake Reflector, `respond` latency is unchanged (+0 ms) and the turn log has `reflection_skipped`.
- Nothing outside `Reflection` reaches the engine; leak guards (T-CM2) are tested against adversarial fake outputs
  (a `note` / `memory` naming an unreleased fact, a ref to a hidden fact, `lieStance` for a non-lie).
- `DIRECTOR=rules` (default): identical behaviour to before this task.

## 9. Risks

- **The actor may over-read the direction** (acts too much, or hints at hidden facts by tone): keep `note` short,
  guard it, read transcripts; `DIRECTOR=rules` is the escape hatch.
- **A leaking `note` that the matcher misses** (paraphrase, synonym): the matcher only knows case keywords and lay
  wording. Mitigation: prompt rule, short notes, `refs` restricted to released items; extend with an LLM check only if
  the eval (T-CM7) shows leaks.
- **Stale advice:** the Reflection applies one turn late and the situation may have changed. Applied only to the next
  turn; never carried over.
- **Cost / rate limits:** one bigger-model call per turn; abort superseded calls; cap `maxTokens`.
- **Memory bloat:** the engine caps accumulated `memory` (T-CM2; suggest ≤ 12 items); never contradict earlier memory.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM11 done: createReflector in @vip/engine (src/brain/), wired into defaultDeps(); DIRECTOR=hybrid applies Reflection guarded (direction/memory/mood/lieStance), never waited for; measured: reflect p50 <ms>, applied-in-time rate <x>%; proposed REFLECTOR_MODEL=<model>. Known gaps: …`
