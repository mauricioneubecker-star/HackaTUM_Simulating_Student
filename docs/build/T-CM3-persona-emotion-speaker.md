# T-CM3 — Persona, emotion & Speaker

> Self-contained brief. Read first: `CLAUDE.md` (§3 domain rules!), [`docs/build/README.md`](README.md),
> `coordination/CONTRACTS.md` §1 and §5, `packages/shared/src/runtime.ts` (sections 4 and 5), the
> personas in `cases/*.case.json`. Branch: `t-cm3-persona` · Issue: [#2](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/2) (`T-CM3`) · Area: `patient-engine`.
> Work **Stage 1** (§6) first; Stage 2 items only after M4 (README §5).

## 1. Goal

Make the patient sound like a person, and make two personas of the same case feel different:
a persona profile (baseline mood, style rules, length, voice, turn timing), a simple explicit affect
model that reacts to how the student talks, a voice styler that turns affect into OpenAI TTS
`instructions`, the Speaker prompt and markup, a streaming markup parser and the OpenAI LLM client.
Stage 2: OCEAN / Level-2 fields, per-sentence styling, the scenario runner.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/persona/` (`PersonaProfileFactory`, style presets) | `packages/engine/src/{cases,director,engine,log,cli}/` and `src/index.ts` (T-CM2) |
| `packages/engine/src/affect/` (`AffectModel`, `VoiceStyler`) | `apps/*` |
| `packages/engine/src/speaker/` (prompt template, `LlmSpeaker`, `MarkupParser`) | `packages/shared/src` — additive changes allowed (D-CM9: patch bump + changelog + `→ CM`); breaking: ask CM first |
| `packages/engine/src/llm/` (`OpenAiLlmClient`, `FakeLlmClient`) | `cases/*.json` (propose persona tweaks to CM) |
| `packages/engine/src/scenarios/` (runner, **stage 2**) + `packages/engine/scenarios/*.json` | `packages/engine/src/eval/` (T-CM7/T-CM8) |
| `packages/engine/test/{persona,affect,speaker,llm,scenarios}/` (T-CM2 owns `test/{cases,director,engine,log}/`) | |
| Touchpoints (announce first): `src/engine/deps.ts` (swap stubs → `personaDeps()` in **S1.6 Integration**), `src/engine/llmClient.ts` (T-CM2's `createLlmClient`: wire in `createOpenAiLlmClient` in S1.6), `src/index.ts` (send T-CM2 your exports), `package.json` (stage-2 deps via the README §8 lockfile workflow) | |

## 3. Interfaces

**Implements** (`packages/shared/src/runtime.ts`): `PersonaProfileFactory` → `PersonaProfile`
(`VoiceProfile`, `TurnTimingProfile`), `AffectModel` (`AffectSnapshot`, `AffectState`, `EmotionLabel`),
`VoiceStyler`, `Speaker`, `MarkupParser` → `ParsedSentence`, `LlmClient` (`LlmRequest`, `LlmStreamItem`);
uses `EMOTION_TAGS`, `MARKUP_PATTERNS`, `SpeakerContext`, `FactRelease`, `TurnAnalysis`, `StudentAct`.

**Exports** (plugged into T-CM2's `EngineDeps` in `src/engine/deps.ts`):

```ts
export const personaFactory: PersonaProfileFactory;                         // src/persona
export function createAffectModel(profile: PersonaProfile): AffectModel;    // src/affect
export const voiceStyler: VoiceStyler;                                      // src/affect
export function createLlmSpeaker(llm: LlmClient, config: EngineConfig): Speaker;   // src/speaker → EngineDeps.speakers.llm
export function buildSpeakerMessages(ctx: SpeakerContext): LlmRequest["messages"]; // src/speaker (pure, tested)
export function createMarkupParser(allowedTags: EmotionTag[]): MarkupParser;       // src/speaker
export function createOpenAiLlmClient(opts?: { apiKey?: string; maxRetries?: number; timeoutMs?: number }): LlmClient; // src/llm
export class FakeLlmClient implements LlmClient { constructor(script: string[] | ((req: LlmRequest) => string), opts?: { firstTokenMs?: number; deltaMs?: number }) }
export function personaDeps(): Pick<EngineDeps, "personaFactory" | "affectModel" | "voiceStyler" | "markupParser"> & { speakers: Pick<EngineDeps["speakers"], "llm"> };
```

`EngineDeps` is typed in `@vip/shared` (`runtime.ts` §7). Speaker selection is **not** yours to decide at runtime:
the engine factory picks `speakers[config.speaker ?? "template"]` (one rule, CONTRACTS §5 0.1.1); you provide
`speakers.llm`, T-CM2 provides `speakers.template`.

`SpeakerContext` is built by T-CM2 (`src/engine/`). Until T-CM2 lands, build contexts by hand in
`test/fixtures/` (one opening, one mid-conversation per persona of the angina case).

## 4. Behaviour spec

### 4.1 Persona profile (`PersonaProfileFactory.build`, pure)

Style presets table in `src/persona/presets.ts` (tune by listening; values are starting points):

| style | baseline anxiety / irritation / sadness | expressiveness | speed | timing minInterruption / minEndpointing / maxEndpointing (ms) |
|---|---|---|---|---|
| neutral | .20 / .10 / .10 | 1.0 | 1.00 | 500 / 500 / 3000 |
| anxious | .60 / .10 / .20 | 1.1 | 1.05 | 400 / 400 / 2500 |
| distrustful | .30 / .35 / .10 | 0.8 | 1.00 | 600 / 600 / 3000 |
| impatient | .20 / .45 / .05 | 1.0 | 1.10 | 450 / 300 / 1500 |
| stoic_minimiser | .35 / .20 / .10 | 0.5 (hides it) | 0.95 | 500 / 600 / 3000 |
| verbose | .25 / .05 / .10 | 1.1 | 1.05 | 700 (hard to interrupt) / 500 / 3000 |
| withdrawn | .30 / .10 / .45 | 0.6 | 0.90 | 600 / 900 / 4000 |

- `baselineAffect`: table + pain .2 (+.2 if `mood` mentions pain/breathless/fever/tired) + embarrassment 0; `disclosurePolicy` guarded/concealing: irritation +.05. Label/intensity derived (4.2).
- `baselineRapport` = `behaviour.rapportStart`.
- `maxSentences`: terse 2, average 3, chatty 4.
- `styleRules`: preset lines per style and per `disclosurePolicy` (e.g. stoic_minimiser: plays symptoms down (no quoted example since #124); minimising: "Make things sound smaller than they are, but never deny a fact you are given."; concealing: "Give the minimum; make the student ask again."; open: "Answer readily."), persona `rules.do` is not appended (printed separately under Habits by `buildSpeakerContext`).
- `voice`: `ttsVoice` = `voice.ttsVoiceId` (OpenAI voices: alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer); `allowedTags` = `voice.allowedTags ∩ EMOTION_TAGS`; `baseInstructions` from name, age, occupation if present and style ("Speak as Frank, a 58-year-old man, plain everyday English, no accent."); never from origin or ethnicity.
- **Stage 2** — Level 2 (if present): OCEAN `N` shifts anxiety baseline by (N−50)/100, low `A` (< 40) irritation +.1, `E` ±1 maxSentences (clamped 1–4); `turnTaking.assertiveness` interpolates minInterruption 300–900 ms; `hesitancy` > .6 adds "hesitate before answering" to styleRules.
- Throws for an unknown `personaId`.

### 4.2 Affect model (`createAffectModel(profile)`)

State: `anxiety, irritation, sadness, pain, embarrassment` ∈ [0,1] + `rapport` ∈ [0,1].

`onStudentTurn(prev, analysis, {turn, studentInterrupted})`:

1. **Decay** toward baseline: `x += 0.25 · (baseline − x)` for each dimension (embarrassment 0.5, fast).
2. **Appraisal** (deltas, × style sensitivity in brackets; clamp 0–1):

| Signal | Effect |
|---|---|
| `empathy_statement` | rapport +.08 (distrustful ×0.6, anxious ×1.3); anxiety −.08 |
| `reassurance` | anxiety −.04 (anxious −.12); rapport +.03 |
| `open_question`, `greeting` | rapport +.02 |
| `small_talk` | rapport +.03 (verbose, withdrawn); impatient irritation +.05 |
| `jargon` | irritation +.08 (impatient ×1.5); rapport −.03; anxious: anxiety +.05 |
| `repeat_question` | irritation +.10 (impatient ×1.5) |
| `multi_question` | irritation +.05 (impatient ×1.5) |
| `unclear` | irritation +.03 |
| `studentInterrupted` | irritation +.10; rapport −.04 |
| `summary`, `closing` | anxiety −.05 |

`onReleases(prev, releases)`:

| Release | Effect |
|---|---|
| `toStage: "corrected"` of a lie (cue set) | embarrassment +.5; distrustful: irritation +.1 |
| sensitive fact (category `social.alcohol`, `social.drugs`, `family_history`, sexual history; or release `because` from a rapport gate) | anxiety +.10 |
| fact of category `symptom*` being described | pain +.05 (transient) |
| ICE `concern` released (3rd, optional parameter `iceReleases`, added in §5 v0.1) | sadness +.10, anxiety +.05 |

**Director input (Stage 1, D-CM15 / D-CM16; CONTRACTS §5 0.1.4 / 0.1.5) — appraisal stays Stage 1; its source in Stage 1 is the brain's `BrainDecision.appraisal` (the engine puts the guarded, already-clamped deltas into `analysis.appraisal`); in Stage 2 also the hybrid LLM analyzer.** `onStudentTurn` also reads the optional `analysis.appraisal.deltas` (LLM analyzer / brain, keys: the five dimensions + `rapport`): after decay and the rule signals, add each delta **clamped to ±`APPRAISAL_MAX_DELTA` (0.2) per dimension per turn** (rules and appraisal together never move a dimension by more than 0.2 per turn beyond decay), then clamp to 0–1. **Stage 2 (D-CM16):** the Reflector's `moodTarget` needs no new interface method: the engine (T-CM2 `applyReflection`) turns it into deltas (`target − current`, pre-clamped) and merges them into `analysis.appraisal.deltas` before calling `onStudentTurn`. With `director: "rules"` (no appraisal) behaviour is unchanged. `appraisal.reason` is log-only, never shown to the actor.

**Stage 1 scope:** decay + about five signals (`empathy_statement`, `jargon`, `repeat_question`,
`studentInterrupted`, caught lie → embarrassment); the rest of the tables is **stage 2**.

**Label and intensity** (after every update): `d = max(dimension − 0.3)`; if all dimensions < 0.3 →
`calm` (**stage 2:** `guarded` if style ∈ {distrustful, withdrawn} and rapport < 0.4, or `relieved` if anxiety
fell ≥ .2 below its baseline after reassurance). Else label of the dominant dimension:
anxiety → `anxious`, irritation → `irritated`, sadness → `sad`, pain → `in_pain`,
embarrassment → `embarrassed`. `intensity = clamp(max dimension × expressiveness)`.

> **Superseded by #94 / D-RM2 / D-CM51 (2026-11-28), text above kept:** labels are now `neutral` + Anam's 11 cues.
> Below 0.3 → `neutral`; anxiety → `concerned`, irritation → `angry`, sadness → `sad`, pain → `distressed`,
> embarrassment → `concerned`. The finer mood (anxious vs embarrassed, pain) comes from the dimensions via the engine's
> `fineMood` (`packages/engine/src/affect/mood.ts`). The stage-2 `guarded` / `relieved` ideas became #95's positive
> cues (`expressCue`, `packages/engine/src/affect/expression.ts`): `warm`, `happy`, `playful`, `laughter`, `curious`,
> `surprised` (never over a negative feeling). CONTRACTS §5 0.2.0.

Same disease, different feel = different baselines, sensitivities, styleRules, maxSentences, voice,
speed and timing. Downplayer and worrier must differ in the affect trace of the same scenario (test).

### 4.3 Voice styler (`voiceStyler.instructions(voice, affect, tags?)`)

`baseInstructions` + one affect phrase by label × intensity band (low < .4 ≤ mid < .7 ≤ high), e.g.
anxious: "sound a little worried" / "worried, slightly faster, a bit breathless" / "very anxious, voice
tight, quick breaths"; irritated: "a bit curt" → "clipped and annoyed"; sad: "quiet, lower energy";
in_pain: "strained, short pauses between phrases"; embarrassed: "hesitant, quieter, awkward";
guarded: "flat, reserved, careful"; relieved: "warmer, more relaxed"; calm: "even and relaxed".
> #94/#96 (kept above): the styler keys on `fineMood` (the old label names, calm → neutral) and adds tone / pace / speed
> lines for the positive cues (happy, warm, playful, curious, supportive, surprised, laughter).
Optional `tags` (per-sentence styling, **stage 2**): `sighs` → "start with an audible sigh", `voice_shaky` → "voice slightly shaky".
≤ 400 characters *(900 since #75, §5 0.1.25; 1400 since the 19:5x listen check, persona resting tone + voice character)*, no medical content, no accent. Deterministic for equal input.

### 4.4 Speaker prompt (`buildSpeakerMessages`) — stable prefix first, turn data last

Message layout (keeps OpenAI prompt caching effective: the prefix is identical every turn of a session):

1. `system` — **stable**: role ("You are {name}, {age}. You are the patient in a consultation with a doctor."), biography, general rules (below), `styleRules`, `rules.do` / `rules.never`, `mood`, `negatives` ("You definitely don't have: …"), output format and markup, `allowedTags`, `maxSentences`.
2. `history` as alternating `user` (student) / `assistant` (patient, clean heard text) messages — up to
   `EngineConfig.historyTurns` (default **40**, i.e. the whole interview), so improvised non-medical details
   stay in context and consistent. Explicit improvisation memory (OD-18: log improvised details, keep them in
   state) is stage 2 for the rule-only Director; with `director: "hybrid"` the Reflector's `memory` covers it (D-CM15, below; **Stage 2 since D-CM16**: in Stage 1 `memory` is unset).
3. final `user` — **turn-specific**: current affect (label + intensity as words: "a little / quite / very"), rapport band (low / medium / high), "Already said" (`factsSaid`, `iceSaid`), "Say now" (`factsNow` with ids and cues, `iceNow`), deflections, opening/end instructions, then the student's utterance.

**Direction (Stage 1, from the brain, D-CM16) and memory (Stage 2 since D-CM16) (since `SpeakerContext` v0.3.1, D-CM15).** `direction` stays Stage 1 (source: `BrainDecision.direction` after the engine guard); `memory` (Reflector) is Stage 2 and unset in Stage 1. When `ctx.direction` / `ctx.memory` are set, the turn-specific `user` message (never the stable system prefix) adds: a "Play this turn" line `ctx.direction.intent` + `note` (e.g. "hesitate: glance away before admitting the smoking"), and a "Details you improvised earlier (stay consistent)" list from `ctx.memory`. The prompt treats the direction as acting advice only: it adds **no** medical facts and never overrides "Say now" / "Already said"; tone is still set by VoiceStyler. Both absent = prompt identical to today (stable-prefix test stays valid).

General rules (fixed text in the template; CONTRACTS §1 says they live here, not in cases):

- Lay language only, never medical terms ("my chest feels tight", not "angina"). If the student uses jargon, show you don't quite follow.
- At most `maxSentences` sentences. **First sentence short (≤ 8 words)** so the voice starts fast.
- Medical content is a closed world: state only medical facts from "Say now" and "Already said". Anything else medical (symptom, illness, drug, test): lay negative ("Not that I've noticed.") or "I don't know". The "definitely don't have" list are firm negatives.
- You may improvise non-medical everyday details (family, work, hobbies) that fit the biography; stay consistent with earlier answers. Never contradict "Already said".
- Never the clinician: no diagnosing, no advice, no questions about the student's health. Worried questions about your own condition are fine if the persona does that.
- Never say or imply you are an AI, a simulation or role-play; if asked, react confused, as the patient.
- No dialect, accent or phonetic spelling.
- Each "Say now" fact in **its own sentence**, close to the given wording (keep numbers and specifics exactly), followed by `{F-id}`; ICE items followed by `{I-id}`. Never write a ref for anything not in "Say now". Show a fact's `cue` (e.g. "embarrassed admission").
- Facts marked as untruth are said as if true. **Structural lie rule (D-CM17, research 16 #1):** for an unresolved untruth (stage `untruth`) the context and the prompt contain only `stated`, never the real value, the `truth` or the corrected wording; the same holds for the brain's `direction.note`. Test: build messages / `speakerPrompt` for a lie fact, serialise, grep for the real value (✔ in `prompt.test.ts`, with T-CM2's `SpeakerContext` builder test).
- Tags: only from the allowed list, in square brackets at the start of a sentence, rarely (≤ 1 per reply usually).
- Deflections: `rapport_too_low` → evade or change the subject in character; `not_in_case` → lay negative; asked for more detail about something already said → "I couldn't say exactly", no new medical detail.
- Opening turn: say the opener (light paraphrase OK) plus any "Say now" items. End: finish with the exit line.
- Nothing to say now: answer briefly in character without new medical facts.

`LlmSpeaker.stream(ctx, signal)`: `llm.stream({model: config.speakerModel, messages, maxTokens: ~60 × maxSentences, temperature: 0.7 (omit for reasoning models), signal})`; passes items through.

### 4.5 Markup parser (`createMarkupParser(allowedTags)`, one per reply)

- `push(rawDelta)`: append to buffer; return clean text that is safe now. Hold back from the first unclosed `[` or `{` (max 40 chars; longer = literal text, flush). Strip `[tag]` and `{F-…}`/`{I-…}`; collapse double spaces; never emit a leading space at the start of a reply.
- Tag names: accept `[laughs nervously]` → `laughs_nervously`; drop tags not in `allowedTags` (record a warning).
- `sentences()`: segment the accumulated clean text with `Intl.Segmenter("en", {granularity: "sentence"})`; a tag belongs to the sentence it precedes; a ref belongs to the sentence it follows.
- `end()`: flush buffer (unclosed markup at the end is dropped).
- Never leaks markup into the clean stream, whatever the delta boundaries. Stage 1: table tests that split each fixture at **every** position (markup split across deltas); stage 2: a fast-check property test.

### 4.6 LLM clients (`src/llm/`)

- `createOpenAiLlmClient`: `openai` SDK `chat.completions.create({model, messages, stream: true, stream_options: {include_usage: true}, max_completion_tokens, temperature?, reasoning_effort?}, {signal})`; yields `delta` items, then one `usage` (`prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`). SDK built-in retries (`maxRetries: 1` for latency), `timeout` ~15 s. No retry library. Abort must cancel the HTTP request.
- **D-CM17 (research 15 L1): `LlmRequest.reasoning?` / `serviceTier?` exist (§5 0.1.7); map them to `reasoning_effort` / `service_tier`; every hot-path call (actor and brain) sends `reasoning: "none"` explicitly (gpt-6-luna defaults to `medium` = ~5 s first token). Candidates: `gpt-6-luna`, `gpt-6.1-terra`; `gpt-5-nano` / `-mini` and `gpt-4.1*` are being retired (README §6).**
- gpt-5.x models are reasoning models: send `reasoning_effort: "none"` or `"minimal"` (values in openai 6.49 `ReasoningEffort`; check which the chosen model accepts), no `temperature`. Option: propose adding optional `reasoningEffort?` and `cacheKey?` (→ `prompt_cache_key`) to `LlmRequest` (non-breaking, §5 → 0.1.1, post in MESSAGES).
- `FakeLlmClient` (yours; T-CM2 uses its own inline fake, so no cross-dependency): scripted replies (array per call, or function of the request), configurable first-token and per-delta delay, splits text into small random-size deltas (exercises the parser), emits usage, honours `signal`.
- **Construction goes through T-CM2's `createLlmClient(config)`** (the only place agent, server and CLI get an
  LLM client; no-op for `SPEAKER=template`). In S1.6 you replace its stub so that it returns
  `createOpenAiLlmClient({apiKey})` whenever `speaker === "llm"` or `analyzerModel` is set.
- Models come from env (`SPEAKER_MODEL`, `ANALYZER_MODEL`), never hard-coded. Candidates in the installed SDK's model list: `gpt-5.4-mini`, `gpt-5.4-nano`, `gpt-4.1-mini` (non-reasoning fallback). **Measure first-token latency once** (live test, ~10 calls per model, **paid — needs your human's explicit yes**, estimate < $0.20 first) and record the result in MESSAGES.

### 4.7 Scenario runner (**stage 2**) (`npm run scenario -w @vip/engine -- <file> [--personas P-a,P-b] [--speaker template|fake|llm]`)

- `scenarios/*.json`: `{ caseId, personas: PersonaId[], turns: [{ student: string, interruptAfterChars?: number }] }`. Write at least: `angina-basic.json` (open question, smoking ×2, alcohol ×2, empathy, summary) and one per other case.
- Runs the real engine (T-CM2's `createEngineFactory` with `personaDeps()`), commits each reply (with simulated interruption if set), prints per persona side by side: transcript, fact stages per turn, affect label/intensity and rapport trace, TTS instructions; writes a JSON report to `logs/scenarios/`. Default speaker `template` (free); `llm` only with `VIP_LIVE=1` and the human's yes.
- Before T-CM2 lands: run the Speaker + affect parts on hand-built contexts.

## 5. Libraries (all Stage-1 libraries are installed — do not add others in Stage 1)

| Need | Use | Status |
|---|---|---|
| Sentence splitting | `Intl.Segmenter` | built in (Node 22) |
| OpenAI chat streaming, retries | `openai` 6.49.0 (`maxRetries`, `AbortSignal`) | installed in `@vip/engine` |
| Validation | `zod` 4.6.7 | installed in `@vip/engine` |
| CLI args (scenario runner) | `node:util` `parseArgs` | built in |
| Seeded variation | `pure-rand` 8.x | **stage 2** |
| Property test of the parser | `fast-check` | **stage 2** |

## 6. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype) — each step ≤ 1 h with its own ✔

1. **S1.1 Persona profile + presets** (1 h): factory, presets (baseline, maxSentences, voice, speed, timing), tests for all 6 personas. ✔ downplayer vs worrier differ in baseline, maxSentences, voice, speed, timing.
2. **S1.2 Affect model + voice styler** (1 h): decay, ~5 signals, labels (calm + dominant dimension), instructions. ✔ same scripted turns give different traces and TTS instructions per persona.
3. **S1.3 Markup parser** (1 h): streaming, refs, tags, segmenter; split-at-every-position tests. ✔ every split gives identical clean text and sentences.
4. **S1.4 Prompt + LlmSpeaker** (1 h): `buildSpeakerMessages` snapshot tests, `createLlmSpeaker`. ✔ prompt contains no field outside `SpeakerContext`; stable prefix identical across turns.
4b. **S1.4b `renderSpeakerPrompt`** (0.5 h, D-CM14, for pipeline A): one instruction string for a speech-to-speech
   model from a `SpeakerContext` — same content as `buildSpeakerMessages` (persona, style rules, maxSentences,
   released lay wording, deflections, history) **without** the markup rules (no `{F-id}`, no `[tags]`), plus the
   VoiceStyler tone line ("sound tired and slightly worried"); exported via `personaDeps()`. Since D-CM15 it also renders `direction` / `memory` (S1.4c; Stage 1 = `direction` only, `memory` Stage 2 since D-CM16). ✔ snapshot test; no field
   outside `SpeakerContext`; no hidden `truth`.
4c. **S1.4c Appraisal + direction (memory → Stage 2 by D-CM16)** (0.75 h, D-CM15; Stage 1 = appraisal + `direction`; the `memory` rendering and Reflection `moodTarget` move to Stage 2, text kept): `AffectModel.onStudentTurn` applies `analysis.appraisal` clamped ±0.2/turn/dimension; `buildSpeakerMessages` and `renderSpeakerPrompt` render `direction` / `memory` in the turn part only. ✔ affect tests (appraisal clamped, absent appraisal = unchanged trace); prompt snapshot with and without direction/memory; stable system prefix identical; still no field outside `SpeakerContext`.
5. **S1.5 LLM clients** (1 h): `FakeLlmClient`, `createOpenAiLlmClient` (abort, usage; mocked `fetch`). ✔ abort stops the stream; usage mapped. **+ D-CM21 `ReplayLlmClient`** (next to `FakeLlmClient`, no network): actor = composes a reply from `cases/phrases/<caseId>.phrases.json` by the `SpeakerContext` (released fact ids + stage, ICE, deflections, end, affect label, persona; markup included), brain = `BrainDecision` from `cases/student-lines/*.lines.json` (exact / normalised text match → topics, acts, `mayTrigger`; unknown line → rule analyzer, event `replay_miss`); streams deltas with configurable first-token / per-delta delays (default 0); deterministic with `EngineConfig.seed`. ✔ replay turn runs through the real Speaker/markup/guard path; same seed = same text; unknown line → `replay_miss`.
6. **S1.6 Integration** (0.5–1 h, with T-CM2): `personaDeps()`, swap stubs in `deps.ts`, wire `createOpenAiLlmClient` into `createLlmClient` (`src/engine/llmClient.ts`; test: `template` → no-op, `llm` → OpenAI client, no network), engine contract suite still green with `speaker: "llm"` + `FakeLlmClient`. **→ M2**
7. **S1.7 Latency probe** (0.5 h, **paid: only after the human's yes**, est. < $0.20): first-token latency per candidate model; propose `SPEAKER_MODEL` in MESSAGES; then listen and tune presets with T-CM4's voice loop. **Extended by D-CM17 into the one approved probe (human's yes given 2026-11-28; scope: ONE run, hard cap $3 via `MAX_USD` in the script, ~$1 expected; anything beyond asks the human again):** script in `scripts/latency-probe/` (announce `scripts/` as a touchpoint, T-CM6 owns it), plan = research 15 §6: brain candidates (`gpt-6-luna` none, + fast mode, `gpt-6.1-terra` none, Luna `low` as control, trimmed schema) and actor candidates (history 10 vs 40), STT final delay (`gpt-4o-transcribe` vs `gpt-realtime-whisper` vs `gpt-live-transcribe`), TTS first audio (`pcm` vs `mp3`). Uses the real brain prompt / schema once T-CM11 S1.2 exists. Results into `docs/build/latency-baseline.md` (run P1) and decisions (`BRAIN_MODEL`, `SPEAKER_MODEL`, `BRAIN_TIMEOUT_MS`, STT / TTS choice, `DIRECTOR=llm` default yes/no) posted on #2 / #15.

### Stage 2 (after the demo works)

- OCEAN / Level-2 fields in the profile; `guarded` / `relieved` labels; full appraisal tables.
- Per-sentence tags → per-sentence TTS styling (with T-CM4): the engine fills the optional `PatientReply.segments`
  (`{text, tags}` per sentence, §5 0.1.2) from the parser; a tag-capable TTS (ElevenLabs, Cartesia) or per-sentence
  OpenAI instructions consume it. `tts {voice, instructions, speed}` stays the OpenAI adapter's view; another provider
  gets a per-provider voice map instead of reusing `ttsVoiceId`.
- **Moved to Stage 2 by D-CM16:** `SpeakerContext.memory` rendering (Reflector memory) and the Reflection `moodTarget` → deltas path (S1.4c, text kept above).
- Improvisation memory (OD-18): record improvised non-medical details (e.g. a dog's name) and keep them in the
  `SpeakerContext` beyond the history window. (Partly moved to Stage 1 by D-CM15 for `director: "hybrid"`: the Reflector's guarded `memory` reaches the prompt via `SpeakerContext.memory`, T-CM11; the rule-only recording of improvised details stays Stage 2.)
- Scenario runner + scenario files (§4.7); fast-check property test for the parser.
- **Research 15 / 16 (D-CM17) — Stage 2 / measure first, one line each:** warm HTTP connection (undici `keepAliveTimeout` ~60 s) and a prompt-cache warm-up call at session start / when the student starts speaking (15 L3 / T10) · actor history 16 vs 40 turns (15 M3) · challenge-turn stance line at the end of the prompt with 3 graded levels, `challengeCount` in `SpeakerContext`, as an **A/B hypothesis** with vs without, plus 1–2 few-shot lines for the lying persona (16 #3, M3 probe) · per-turn closed-world non-answer line for asked-but-unreleased topics (16 #2) · lying persona = low agreeableness (16 #7).

## 7. Test plan (all without network unless `VIP_LIVE`)

- `persona.test.ts`: every persona in `cases/` builds; unknown id throws; `allowedTags ⊆ EMOTION_TAGS`; maxSentences by verbosity; P-impatient endpointing < P-withdrawn endpointing; no origin words in `baseInstructions`.
- `affect.test.ts`: empathy raises rapport (less for distrustful); jargon ×3 makes P-impatient `irritated`; decay returns to baseline within ~8 neutral turns; caught lie → `embarrassed`, decays in ≤ 3 turns; label rules (stage 2: `guarded`, `relieved`); values stay in [0,1].
- `affect.test.ts` additions (D-CM15, Stage 1 via the brain's appraisal since D-CM16): appraisal deltas clamped to ±0.2; no appraisal = identical trace; `prompt.test.ts` additions (`memory` cases Stage 2): direction/memory only in the turn message, absent = unchanged, serialised messages still contain no `truth`.
- `styler.test.ts`: label × band table; ≤ 400 chars; deterministic.
- `markup.test.ts`: "[sighs] Twenty a day, for thirty years. {F-smoking} I'm scared. {I-concern}" → clean "Twenty a day, for thirty years. I'm scared." with refs on the right sentences; markup split across deltas at every possible position; unknown tag dropped; unclosed `{` at end dropped; "Dr. Smith said" not split as a sentence end where Segmenter handles it.
- `prompt.test.ts`: system message identical for two turns of one session; contains general rules, maxSentences, allowedTags; turn message contains `factsNow` ids; serialised messages contain no `truth`/condition `label` of the case (context fixtures + case file grep).
- `llm.test.ts`: FakeLlmClient abort stops the stream; OpenAI client maps usage (mock `fetch` via the SDK's `fetch` option — no network); live smoke test behind `VIP_LIVE`.
Test files live in `packages/engine/test/{persona,affect,speaker,llm,scenarios}/`.

- (stage 2) `scenarios.test.ts`: runner with `template` produces a report with transcript, stages and affect trace for 2 personas.

## 8. Acceptance criteria (Stage 1)

- `npm run check` green; no paid calls in default tests.
- `runEngineContract` (T-CM2's real engine) passes with `personaDeps()` and `FakeLlmClient` scripted markup.
- Two personas of one case differ in maxSentences, affect trace, voice and TTS instructions (unit tests).
- Prompt: stable system prefix, turn data last; no hidden case data reachable.
- First-token latency per candidate model recorded (after the human's yes), `SPEAKER_MODEL` default proposed.

## 9. Risks and gotchas

- **gpt-4o-mini-tts has no inline audio tags.** `[sighs]` etc. are Speaker markup only: stripped before TTS and transcript, used for subtitles/face/logs. Tone comes from `instructions` per reply (per-sentence instructions = stretch, needs T-CM4 to synthesize per sentence). Keep the parser's per-sentence tags available: they are what `PatientReply.segments` will carry for tag-capable providers later.
- **Keep the engine provider-neutral (D-CM13, README §9):** `VoiceStyler` output (`PatientReply.tts.instructions`) is only the OpenAI adapter's input. Any TTS provider must be able to style from `plan.affect` / `plan.rapport` + `VoiceProfile` + (Stage 2) `segments` alone, so keep `TurnPlan.affect` filled for every reply and don't encode emotion only in the instruction text. ElevenLabs (T-CM9) maps affect → `voiceSettings` itself.
- TTS `instructions` are fixed per reply (T-CM4 builds a TTS per reply); affect changes inside a reply are not audible unless per-sentence styling is done.
- Long first sentences delay first audio (LiveKit synthesizes sentence by sentence for non-streaming TTS). Enforce "first sentence ≤ 8 words".
- Reasoning models (gpt-5.x) can add seconds before the first token if `reasoning_effort` is not minimal; `max_tokens` is rejected — use `max_completion_tokens`.
- The Speaker may forget `{F-id}` refs or paraphrase numbers; T-CM2's commit falls back (heard if not interrupted). Log `missing_ref` rates in scenarios and tighten the prompt.
- `MARKUP_PATTERNS` are global regexes (`/g`) — stateful `lastIndex`; use `matchAll` or copies.
- Don't put the opener or persona rules containing hidden-fact keywords in the system prompt verbatim if T-CM2's lint W1 flags them (leak risk).
- Persona behaviour must never derive from demographics (CONTRACTS §1); presets key on `behaviour.style` only.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM3 done: persona/affect/styler/speaker/markup/LLM client in @vip/engine (personaDeps() wired in deps.ts); (scenario runner = stage 2); measured first-token: <model> <ms>; proposed SPEAKER_MODEL=<model>. Known gaps: …`
