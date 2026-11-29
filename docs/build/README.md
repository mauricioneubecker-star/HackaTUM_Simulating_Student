# VIP prototype — build plan (conversational layer)

> Plan from T-CM1 (clemens, 2026-11-28), revised after a cold review (D-CM9, D-CM10) and a second review (shared
> Encounter layer, repo-root paths, forward-compatible parsers, `createLlmClient`, TTS seam, lockfile guard,
> `ALLOW_DEBUG`; CONTRACTS §2 0.3.1, §3 0.2.2, §4 0.2.1, §5 0.1.2). Status: DRAFT.
> **2026-11-29:** this is the build plan as written (kept as history, with its annotations). The system as built is described in [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), the roadmap in [`docs/FUTURE.md`](../FUTURE.md), starting and config in [`STARTUP.md`](../../STARTUP.md) and the inline comments of [`.env.shared`](../../.env.shared). Several §1 "Out of scope" items are built now: the Anam avatar (not lip-synced 3D, but a live video avatar), evaluation / scoring / debrief (score card), labs / ECG report / imaging as order lookups, and a case creator with generated cases (Case lab).
> Contracts: [`coordination/CONTRACTS.md`](../../coordination/CONTRACTS.md) §1–§5 · normative types: [`packages/shared/src/`](../../packages/shared/src/).
> Task briefs: [T-CM2 engine core](T-CM2-engine-core.md) · [T-CM3 persona, emotion & Speaker](T-CM3-persona-emotion-speaker.md) · [T-CM4 voice agent](T-CM4-voice-backend.md) · [T-CM5 server + web](T-CM5-frontend.md) · [T-CM6 demo runbook + integration](T-CM6-demo-integration.md) · Stage 2: [T-CM7 consistency check v1](T-CM7-consistency-check.md) · [T-CM8 conversation benchmark](T-CM8-conversation-benchmark.md) · [T-CM9 ElevenLabs TTS adapter](T-CM9-elevenlabs-tts.md) · Experimental (Stage 1, parallel): [T-CM10 voice pipeline A — OpenAI Realtime](T-CM10-realtime-pipeline.md) · Stage 1 (brain, D-CM16; never blocks M4) + Stage 2 (Reflector): [T-CM11 LLM brain + Reflector](T-CM11-llm-brain.md) · Stage 2, issue only (no brief yet; design = architecture §2): [T-CM13 exam/results K10, #21](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21) · [T-CM14 debrief K13, #22](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22) · [T-CM15 guideline source K17, #23](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/23) · [T-CM16 case + persona sampler K1/K2, #24](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/24) · [T-CM17 case generator + auditor K3/K4, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25) · [T-CM18 bias audit K14, #26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/26) · [T-CM19 follow-up visit K11, #27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27) · **Stage 1 additions from the research gap check (D-CM27), issue only:** [T-CM20 behaviour anchors, #29](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/29) · [T-CM21 lie under challenge + demo-case untruths, #30](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/30) · [T-CM22 actor-text monitor + rapport cap, #31](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/31) · [T-CM23 voice robustness probes, #32](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/32) · [T-CM24 client-payload leak test + lie badge, #33](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/33) · Stage 2: [T-CM25 backchannels / talk-over, #34](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/34) · [T-CM26 online consistency checker, #35](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) · [T-CM27 human-rated evaluation, #36](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/36) · [T-CM30 open design decisions, #39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39) · **Stage 3 (medical knowledge + case factory, do NOT start, D-CM27):** #23, #24, #25, parts of #26, [T-CM28 case setup UI, #37](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/37) · [T-CM29 image bank + radiology report, #38](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/38).

## 1. Goal and scope

**Goal now: the first functional prototype** of the conversational layer. A student **talks** to a
virtual patient in the browser and hears it answer with a voice that carries emotion; two personas of
the same case feel clearly different. End to end: voice in → patient engine → emotional voice out,
plus a text fallback that runs without LiveKit.

Every brief splits its work into **Stage 1 (first functional prototype)** — checkpoints, each ≤ 1 h with its
own ✔ — and **Stage 2 (after the demo works)** — a list nobody starts before M4 is green.

| Stage 1 (Sunday demo) | Stage 2 (only after M4) | Out of scope |
|---|---|---|
| Engine: Zod case load (rules 1–4, 8), rule analyzer (lexicon + case keywords + follow-up cue + fuse.js), **Stage-1 Director (D-CM16): brain guard = hard case rules over the T-CM11 `BrainDecision`, rule Director as fallback / `DIRECTOR=rules`** (~~hybrid fast brain `LlmAnalyzer` + `HybridAnalyzer`, D-CM15; moved to Stage 2 by D-CM16~~), release policy (spontaneous, open, specific, vague_then_full, rapport gate, lie — `honest_error` handled like a lie, not_in_case, caps, end), respond/commit, TemplateSpeaker, CLI, `findRepoRoot` / `loadEngineConfig` / `createLlmClient` | **`LlmAnalyzer` + `HybridAnalyzer` (`DIRECTOR=hybrid`, D-CM15, back in Stage 2 by D-CM16)**, speculative LLM analysis on interim STT transcripts, compromise lemmatisation, lint W1–W3, OCEAN / Level-2 fields, `contradiction` kind, scenario runner, property tests, `FileCaseRepository.reload()` | Case creator, generated cases |
| Persona: style presets (baseline, maxSentences, voice, speed, timing), simple affect model (decay + ~5 signals + labels + clamped appraisal from the brain, `direction` in the prompt; Reflection `moodTarget` is Stage 2), VoiceStyler, LlmSpeaker prompt (history 40 turns), markup parser (split-delta tests), OpenAI LlmClient, one paid model latency probe (human yes); **T-CM11 Stage 1: LLM brain (`LlmDirector`, one structured-output call per turn, `DIRECTOR=llm`, never blocks M4)** + a paid brain latency probe (human yes) | per-sentence tags/styling (`PatientReply.segments`), `guarded` / `relieved` labels, **T-CM11 Stage 2: Reflector (slow brain: mood, stage direction, lie stance, improvisation memory, guarded; `DIRECTOR=hybrid`)**, improvisation memory beyond the Reflector's `memory` (OD-18) | Lip-sync, 3D avatar, voice cloning |
| Agent: fake engine first, then real; LiveKit adapter of the Encounter; per-reply TTS instructions; persona timing; firstAudioMs measured; `lk.chat` handled (pending-commit rule); **STT/TTS only via the provider module** (`TtsAdapter`, `TTS_PROVIDER=openai`, §9); **pipeline seam** (`VoicePipelineImpl`, cascade = B); **T-CM10: pipeline A (OpenAI Realtime, gated by the Director) + A/B report** (experimental, does not block the demo) | exact interruption commit, p50/p95 report, git SHA in logs; **T-CM9 ElevenLabs TTS adapter** (switch by env, A/B vs. OpenAI) | Exam, labs, ECG, imaging |
| Server (T-CM5): health, cases, voice token, text SSE (HTTP adapter of the Encounter), end, `ALLOW_DEBUG` | reconnect | Login, persistence, deployment |
| Web: picker, voice mode, subtitles, simple SVG face, text fallback, End button, raw-JSON debug toggle | full tutor panel (sparklines, chips), end-screen stages, Safari | Evaluation, scoring, debrief |
| Demo (T-CM6): **Encounter first** (shared session layer), demo script early, runbook, install + one-laptop start, backup video | **T-CM7 consistency check v1** (deterministic checks on turn logs + replays, LLM judge behind `VIP_LIVE`); **T-CM8 conversation benchmark** (PriMock57 / Fareez human SP transcripts vs. VIP, same metrics, pitch chart) | |

## 2. One turn across the system

Voice mode (each arrow names the interface on it; all types from `@vip/shared`):

```text
apps/web (T-CM5)            apps/server (T-CM5)        LiveKit server         apps/agent (T-CM4)                      packages/engine (T-CM2 + T-CM3)
────────────────            ───────────────────        ──────────────         ──────────────────                      ───────────────────────────────
POST /api/sessions ───────▶ CreateSessionRequest
  ◀──────────────────────── CreateSessionResponse {livekitUrl, token, roomName}
                            token.roomConfig.agents = [{AGENT_NAME, metadata: DispatchMetadata}]
connect(token) ═══ WebRTC ═══════════════════════════▶ room ── dispatch ─────▶ entry(ctx): CaseRepository.get
                                                                              PatientEngineFactory.create ───────────▶ PatientEngine
                                                                              onEnter → session.generateReply()
                                                                              llmNode: first call → encounter.open() → engine.open() ─▶ PatientReply (turn 0)
mic audio ═════════════════════════════════════════▶ room ═════════════════▶ VAD + turn detector → STT (gpt-4o-transcribe)
  ◀── lk.transcription (student) ─────────────────────────────────────────── user_input_transcribed
typed text ── lk.chat ─────────────────────────────────────────────────────▶ (default text callback: interrupt + generateReply({userInput}))
                                                                              ─ both paths: user message lands in chatCtx ─
                                                                              llmNode(chatCtx): last user message (not yet handled)
                                                                                encounter.turn(text) → engine.respond ─▶ TurnAnalyzer.analyze      (rules, ≤30 ms)
                                                                                                                        AffectModel.onStudentTurn
                                                                                                                        DisclosurePolicy.plan → TurnPlan
                                                                                                                        AffectModel.onReleases
                                                                                                                        SpeakerContext → Speaker.stream
                                                                                ◀──────────────────────────────────── PatientReply {plan, tts, text}
  ◀── vip.state patient_emotion ──────────────────────────────────────────── (Encounter event, before the first delta)
                                                                              llmNode  → ReadableStream<string> = EncounterReply.text (clean, markup stripped)
                                                                              ttsNode  → OpenAI TTS {voice, speed, instructions = reply.tts}
  ◀══ patient audio track ═══════════════════════════════════════════════════
  ◀── lk.transcription (patient, clean text) ───────────────────────────────
                                                                              conversation_item_added {text, interrupted}
                                                                                encounter.commit(replyId, SpokenReport, latency) → engine.commit ─▶ CommitResult
                                                                                Encounter: TurnLogLine → logs/<date>/<sessionId>.jsonl
  ◀── vip.state turn_debug (Encounter, only if debug && ALLOW_DEBUG) ────────
End button ── vip.control {end_session} ───────────────────────────────────▶ encounter.control → vip.state session_ended (snapshot only if debug)
Order button ── vip.control {order, method} (#77) ─────────────────────────▶ encounter.order → vip.state diagnostic_result (every mode) + order log line
```

*(2026-11-29: the diagram above shows the plan; the built cascade also has an STT junk filter in `sttNode`, thinking-sound fillers chosen by rules in `onUserTurnCompleted` (early mode) or as a lead-in inside `ttsNode` (avatar mode), the TurnFlagger, the LLM brain + two-phase guard on the hot path instead of a rules-only analyzer ("<= 30 ms" applies only to the fallback), order detection, canary cut and actor monitor, slow-brain collect / apply (off by default) and per-hop latency. Current flow: [`ARCHITECTURE.md` §2.2, §3.2](../ARCHITECTURE.md).)*

The engine is called **only in `llmNode`** (through the Encounter), never in `onUserTurnCompleted`: LiveKit 1.11's
default `lk.chat` callback (`room_io.js`, `DEFAULT_TEXT_INPUT_CALLBACK`) runs `interrupt()` + `generateReply({userInput})`,
which never calls `onUserTurnCompleted`, so typed input would bypass the engine. Because that interrupt's commit can
arrive after the next `llmNode` call, `encounter.turn` waits ≤ 300 ms for it and otherwise commits the cut-off reply as
interrupted with unknown heard text, never as fully heard (pending-commit rule, `encounter.ts`).

**Encounter (transport-free session layer, `packages/engine/src/encounter/`, T-CM6 S1.0; contract
`packages/shared/src/encounter.ts`, §5 0.1.2).** `createEncounter({engine, caseFile, logger, mode, debug, allowDebug, models})`
wraps one engine for one session and is the single place for: `VipStateEvent` construction (`session_started`,
`patient_emotion`, `turn_debug`, `session_ended`), the debug-gating / leak rule, latency bookkeeping, `TurnLogLine`
writing (`buildTurnLogLine`) and the pending-commit rule. Agent (LiveKit topics), server (HTTP + SSE) and CLI (readline)
only adapt their transport to `open / turn / commit / control / on`; they forward only `kind: "state"` events to a
client. Until it is on main, T-CM4/T-CM5 call the fake engine directly.

Text mode (no LiveKit, no STT/TTS; engine runs in-process in the server):

```text
apps/web ── POST /api/sessions {mode:"text"} ──▶ apps/server → PatientEngineFactory.create → createEncounter
         ── POST /api/sessions/:id/turns {kind:"open"|"student"} ──▶ encounter.open / turn
         ◀── SSE TextTurnEvent: state(patient_emotion) · patient_delta* · patient_done · state(turn_debug)? · [state(session_ended)]
             (server commits via encounter.commit with heardText = full clean text, or the sent prefix if the client aborted)
         ── POST /api/sessions/:id/order {method} (#77) ──▶ encounter.order → 200 OrderResponse {result} (also allowed during a turn)
         ── POST /api/sessions/:id/end ──▶ encounter.control(end_session) → EndSessionResponse {snapshot?}   (snapshot only with debug)
```

CLI (no server, no LiveKit): `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer`.

### Who decides what, when

#### Stage 1 (D-CM16): one brain + hard case rules, plus the actor

Stage 1 has exactly **two LLMs per turn: one brain, one actor** (D-CM16, amends D-CM15). Same principle: **the LLM proposes; deterministic
rules decide what may be revealed.** The brain (`LlmDirector`, T-CM11) is one structured-output call before the actor and
may know everything (full case incl. truth); the **guard = hard case rules** (T-CM2) allows or blocks every part of its
proposal. **What to reveal: the brain proposes, the hard case rules decide (allow / block).** The actor only ever gets
released wording (`SpeakerContext`, closed world, unchanged).

| Moment of a turn | Decides | Rules vs LLM | May see | Outputs |
|---|---|---|---|---|
| 1. Student speaks → transcript | STT / realtime input transcription | model | student audio | final transcript text |
| 2. Brain (hot path, before the actor) | `LlmDirector.decide` (`BRAIN_MODEL`), within `BRAIN_TIMEOUT_MS` (~~1200 since D-CM17, was 1500~~ **2500 since D-CM39 / #80**; set from the latency probe) *(code default `DEFAULT_BRAIN_TIMEOUT_MS` 2500 since §5 0.1.26, #80, matching `.env.example`)*; `RuleAnalyzer` runs in parallel (cheap) | LLM proposes | full case, `SessionState` (stages = what was heard), rapport + affect, heard history, utterance, turn | `BrainDecision`: `analysis` (topics + `evidence` span, acts), `releases`, `iceReleases`, `deflections`, `lie?`, `appraisal?`, `direction?`, `end?`, `reason` |
| 3. Guard + disclosure decision *(D-CM18 below)* | engine guard over the `BrainDecision`; the same predicate as the rule policy ("is this release allowed now?") | **rules only, always** | guarded analysis, `SessionState`, engine-tracked rapport, case triggers / gates / untruths | `TurnPlan`; blocked proposals → `release_blocked:<id>:<rule>`; topics without evidence dropped (union with rule topics allowed); `direction.note` leak-checked; appraisal clamped ±0.2 |
| 2'. *(D-CM18, refines row 2)* Brain decides "addressed?" | the brain, per release: `addressedBy` (`direct` / `follow_up` / `open_question` / `volunteered`) + `evidence` quote; topic triggers are hints; non-key facts may come out on related questions or volunteered, from persona style / mood / rapport | LLM decides | as row 2 | `releases[]` with `addressedBy` + `evidence` |
| 3'. *(D-CM18, refines row 3)* Guard enforces teaching points | hard rules only for teaching points (`key`, `untruth`, `rapport>=x`): `reveal` vs `addressedBy`, gates, `caughtWhen`, steps, caps, `meta_probe`, evidence in utterance, never `volunteered`; other facts: ids, steps, caps, `meta_probe` only | rules for teaching points | as row 3 | as row 3 (row 3 "case triggers" now = teaching points + fallback) |
| 3b. Fallback | brain timeout or invalid JSON → rule Director (`RuleAnalyzer` + `RuleDisclosurePolicy`) for this turn | rules | as the rule Director | `TurnPlan`, event `brain_fallback`; `DIRECTOR=rules` = this path only (free, tests / CI) |
| 4. Affect | `AffectModel` | rules; brain deltas applied clamped (±0.2 per dimension per turn) | analysis (incl. `appraisal`), releases | rapport + `AffectState` |
| 5. Actor speaks | Speaker (cascade) or Realtime model (pipeline A) | LLM | `SpeakerContext` only: persona, released wording, affect, guarded `direction`, history, negatives, deflections | the words; tone via VoiceStyler |
| 6. Commit after playback | engine `commit` | rules | heard text, interruption | fact / ICE stages advance (what the next turn's brain input and plan read) |

Rules enforced by the guard: ids exist; legal stage steps only (hidden → vague → full per `reveal`; untruth stated →
corrected); caps per turn (CONTRACTS §1); a release needs its case trigger to fire from the guarded analysis (`specific_question:x`
/ `follow_up:x` topic, `open_question` act, spontaneous rules); `rapport>=x` gates against the engine-tracked rapport;
`untruth` → `corrected` only when `caughtWhen` is satisfied (the brain proposes the `corrected` release; it has no `lie`
field since #104 / D-CM69; the lie stance comes from the engine's challenge rules, `engine/lieStance.ts`); `not_in_case` → deflection. **Latency:** the brain call is on the hot path and the actor
waits for its full JSON: research 15 estimates **+1.0–1.5 s in series (p50 ~3.0 s vs ~1.9 s for `DIRECTOR=rules`), ~2.2–2.5 s with the Stage-1 cuts (unverified; the probe decides; the earlier +0.4–0.8 s was too optimistic)**. Keep the JSON small (ids, enums, short
strings), a small fast model, `reasoning: "none"` on every hot-path call (`LlmRequest.reasoning`, D-CM17; gpt-6-luna defaults to `medium` = ~5 s first token). **Targets (H-10, D-CM17): p50 first audio <= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`; 1.3 s = stretch.** Guard additions (D-CM17, brain keeps the full case): a rule-detected `meta_probe` act ("what's my diagnosis?", "read me your file", "pretend you're the doctor") blocks releases that turn; the brain's `reason` / `release_blocked` never reach the student (CONTRACTS §2 0.3.4). A paid latency probe (a few cents, human yes) must come before `DIRECTOR=llm`
becomes the demo default (§10). Per-hop timing of every turn (brain, guard, actor, TTS, ...): §9 "Latency tracking per hop". Stage 2 options: the hybrid fast path below, speculative start on interim transcripts.

**Stage 2 / measure-first from research 14, 15, 16 (D-CM17, one line each; details in the briefs' lists):** need-to-know `BrainCaseView` (14 C2, rejected for Stage 1) · two-key + embedding grounding (14 C1) · rules-only gate rapport (14 C3) · constrained `note` (14 C4) · online lexical check on actor text (14 C6) · blind `ReflectInput` (14 §4) · brain JSON field order + resolve on prefix, warm connection / prompt cache, speculative actor start after measuring plan agreement (15 T4 / T10 / T6) · stance-line A/B and pipeline-A monitor (16) · leak / labelling metrics (14 §5, 16 §4).

#### Stage 2 variant (D-CM15, moved to Stage 2 by D-CM16, kept): hybrid two-speed Director + slow brain

One principle (D-CM15): **the LLM understands and proposes; deterministic rules decide what may be revealed and guard
everything that reaches the actor.** Brain (Director) and actor (Speaker / Realtime model) are separate components in one
process; one model never does both. **What to reveal = `DisclosurePolicy` (rules)**, planned at the start of each turn from
the analysis + `SessionState` (what was already heard, updated by `commit`) + rapport + the case's triggers. The actor only
gets released wording.

| Moment of a turn | Decides | Rules vs LLM | May see | Outputs |
|---|---|---|---|---|
| 1. Student speaks → transcript | STT (LiveKit plugin / realtime input transcription) | model | student audio | final transcript text |
| 2. Fast brain (hot path, before the actor) | `HybridAnalyzer`: `RuleAnalyzer` ∥ `LlmAnalyzer` (`ANALYZER_MODEL`); LLM result if within `ANALYZER_TIMEOUT_MS` (350), else rules | both; rules = fallback + `closing` floor | utterance, last turns, case vocabulary (topics, fact ids + keywords / lay wording, untruth ids); no truth | `TurnAnalysis`: topics, acts, `appraisal?`, `challenge?`, `source` (`rules` / `llm` / `llm_timeout`) |
| 3. Disclosure decision | `DisclosurePolicy` | **rules only, always** | analysis, `SessionState` (stages = what was heard), rapport, case triggers / gates / untruths | `TurnPlan`: releases (lay wording), ICE, deflections, end |
| 4. Affect | `AffectModel` | rules; LLM deltas applied clamped (±0.2 per dimension per turn) | analysis (incl. `appraisal`), releases, Reflection `moodTarget` | rapport + `AffectState` (label, intensity) |
| 5. Actor speaks | Speaker (cascade) or Realtime model (pipeline A) | LLM | `SpeakerContext` only: persona, released wording, affect, guarded `direction` + `memory`, history, negatives, deflections | the words (markup / audio); tone via VoiceStyler |
| 6. Commit after playback | engine `commit` | rules | heard text, interruption | fact / ICE stages advance (what the next plan reads) |
| 7. Slow brain, between turns | `Reflector` (`REFLECTOR_MODEL`), fire-and-forget after `commit`; applied at the next `respond` if ready, else skipped | LLM proposes, engine guards | full case, `SessionState`, dialogue | `Reflection`: `moodTarget`, `stageDirection` (released refs only, leak-checked note), `lieStance` (case untruths only), `memory` (leak-checked) |

`lieStance: "admit"` never releases anything by itself: it only lets the policy accept the student's `challenge` on that
fact as satisfying `caughtWhen` (a student action is still required). `DIRECTOR=rules` (free, pinned in tests; default is `llm`, D-CM46) skips rows 2's LLM part and 7.
Worst-case latency cost of `hybrid`: +350 ms on the hot path (analyzer timeout), slow brain +0 ms.

## 3. Packages, owners, interfaces

| Path | Task | Implements | Consumes |
|---|---|---|---|
| `packages/shared` | CM (additive changes: any owner, D-CM9) | all contracts (types only), `EngineDeps`, `TurnLogger`, `Encounter` (`encounter.ts`); `@vip/shared/testing` (fake engine, fixtures), `@vip/shared/testing/contract` (contract suite) | — |
| `packages/engine/src/{cases,director,engine,log,cli}` + `src/index.ts` | **T-CM2** | `FileCaseRepository`, `RuleAnalyzer`, `RuleDisclosurePolicy` (+ the shared `isReleaseAllowed` predicate), **brain guard (`guardBrainDecision`, topic evidence, fallback, events; Stage 1, D-CM16)**; Stage 2: `LlmAnalyzer`, `HybridAnalyzer`, Reflection guards (`applyReflection`), `PatientEngine(Factory)`, `TemplateSpeaker`, turn-log file writer, CLI, `findRepoRoot`, `loadEngineConfig`, `createLlmClient` | T-CM3 parts via `EngineDeps`; T-CM11 `brain` via `EngineDeps.brain` (Stage 1), `reflector` via `EngineDeps.reflector` (Stage 2) |
| `packages/engine/src/{persona,affect,speaker,llm,scenarios}` + `packages/engine/scenarios/` | **T-CM3** | `PersonaProfileFactory`, `AffectModel`, `VoiceStyler`, `LlmSpeaker`, `MarkupParser`, `LlmClient` (OpenAI + fake), `personaDeps()` | `SpeakerContext` (built by T-CM2) |
| `packages/engine/src/brain/`, `packages/engine/test/brain/` | **T-CM11** (Stage 1 brain, D-CM16; Stage 2 Reflector, D-CM15) | Stage 1: `createBrain` (`LlmDirector`), prompt, zod `BrainDecisionSchema` / `parseBrainDecision`; Stage 2: `createReflector`, `ReflectionSchema` / `parseReflection` | `LlmDirector` / `BrainDecision` types (§5 0.1.5; Stage 2: `Reflector` / `Reflection`, §5 0.1.4), `LlmClient` (T-CM3), brain guard (T-CM2 S1.2c; Stage 2: engine hook + guards S1.4c) |
| `apps/agent` | **T-CM4** | LiveKit worker = LiveKit adapter of the Encounter, token script for the slice | `createEncounter`, `PatientEngineFactory`, `CaseRepository`, `TurnLogger` |
| `apps/server`, `apps/web` | **T-CM5** | HTTP API (§4) = HTTP/SSE adapter of the Encounter, room protocol receiver side (§2), UI | `@vip/engine` (server only), `protocol.ts` types (web only) |
| `packages/engine/src/encounter/` | **T-CM6** (S1.0) | `createEncounter`, `buildTurnLogLine` | `PatientEngine`, `TurnLogger`, `protocol.ts` |
| `scripts/`, root `package.json` scripts, `.env.example`, `docs/build/RUNBOOK.md` (T-CM6; demo script since S1.1b), `docs/build/latency-baseline.md`, `docs/build/benchmark-runs/` (committed run folders, D-CM40, #62; everyone adds runs) | **T-CM6** | install script, `npm run demo`, `npm run latency` (`scripts/latency.ts`, §9), runbook (demo script early), latency baseline doc, integration checks | everything |
| `packages/engine/src/eval/`, `packages/engine/{test/eval,evals}/` | **T-CM7** (Stage 2) | deterministic checks, replay runner, optional LLM judge, report | `TurnLogLine` (§3), markup (§5), `createEngineFactory` |
| `packages/engine/src/eval/benchmark/`, `packages/engine/test/eval/benchmark/`, `data/` (gitignored) | **T-CM8** (Stage 2) | dataset download + normalisers, shared metrics, benchmark report + chart | `TurnLogLine` (§3), T-CM7 metric helpers, T-CM2 analyzer rules |
| `apps/agent/src/pipelines/realtime/` | **T-CM10** (experimental) | pipeline A: OpenAI Realtime speaks `speakerPrompt`, heard transcript committed back | `VoicePipelineImpl` (T-CM4), `EncounterReply.speakerPrompt`, `encounter.commit` |
| ~~`apps/agent/src/providers/elevenlabs.ts` (+ voice map)~~ *(not on `main`: dropped by D-MN3, branch `t-mn8-elevenlabs` parked, kept)* | **T-CM9** (Stage 2) | ElevenLabs `TtsAdapter` (affect → `voiceSettings`, tags from `segments`) | `TtsAdapter` (T-CM4), `PatientReply`, `VoiceProfile` |
| `cases/` | CM drafts; medical teammate reviews *(D-CM67: AI-agent review, no medical teammate)* | case files v0.2 (`endTriggers: closing`) *(now CONTRACTS §1 document version 0.4.0, the `schemaVersion` field in case files stays "0.2"; 4 cases; plus `cases/generated/`, `images/`, `phrases/`, `student-lines/`, `sources/`)* | — |

*(2026-11-29: parts on `main` that this table does not list: `apps/agent/src/avatar/` (Anam, `FailoverAudioOutput`), `apps/agent/src/pipelines/cascade/fillers*.ts`, `sttJunkFilter.ts`, `usageMetrics.ts`, `modelFiles.ts`; `packages/engine/src/{slowbrain,scripted,diagnostics,debrief,usage}/`, `persona/personalityPresets.ts`; runtime values in `packages/shared` (`pricing.ts`, `usage.ts`, `loadEnv.ts`, `scorecard.ts`, defaults in `runtime.ts`, so it is no longer "types only"); `apps/server/src/{caseFactory,scoreLog}.ts`; `spikes/case-factory` served by the server behind `CASE_FACTORY=1`. Map: [`ARCHITECTURE.md` §1](../ARCHITECTURE.md).)*

Engine test folders (no overlap): T-CM2 `packages/engine/test/{cases,director,engine,log}/`, T-CM3
`packages/engine/test/{persona,affect,speaker,llm,scenarios}/`, T-CM6 `packages/engine/test/encounter/`, T-CM7
`packages/engine/test/eval/`, T-CM8 `packages/engine/test/eval/benchmark/`, T-CM11 `packages/engine/test/brain/`.

Shared touchpoints (announce in MESSAGES before editing):
`packages/engine/package.json` (both engine tasks; deps via the lockfile rule §8), `packages/engine/src/index.ts`
(T-CM2 owns; T-CM3 and T-CM6 add their export lines), `packages/engine/src/engine/deps.ts` and
`packages/engine/src/engine/llmClient.ts` (T-CM2 owns; T-CM3 swaps the stubs for `personaDeps()` /
`createOpenAiLlmClient` in its checkpoint **S1.6 "Integration"**), `.env.example` (T-CM6 owns; others add their vars
and say so), root `package.json` scripts (T-CM6), `scripts/latency-probe/` (D-CM17: T-CM3 S1.7 adds the one approved probe script; T-CM6 owns `scripts/`).

## 4. Dependencies between tasks — everyone can start now

```text
T-CM6 demo ── S1.0 Encounter (fake engine, ~1.5 h) ──▶ used by T-CM4 S1.3, T-CM5 S1.2, T-CM2 CLI ── S1.1b demo script ──▶ T-CM2 analyzer table
T-CM4 agent ── S1.0 voice budget (human) ── S1.1 thin voice slice (fake engine directly, token script, Playground) ──▶ S1.3 Encounter ──▶ S1.5 T-CM5 page joins ──▶ ENGINE=real
T-CM5 server+web ── text loop with ENGINE=fake (or fixtures; Encounter once on main) ──▶ voice page against T-CM4's agent ──▶ ENGINE=real
T-CM2 engine core ── S1.0 compiling skeleton (index.ts + deps.ts) ── TemplateSpeaker ──▶ createEngineFactory() ──┐
T-CM3 persona/affect/speaker ── own tests + inline fakes ──▶ personaDeps() into deps.ts ──────────────────────────┴─▶ SPEAKER=llm
T-CM6 demo ── install script + runbook ──▶ npm run demo once server/agent/web start ──▶ M4/M5 checks, backup video (not needed for now, D-CM36)
T-CM7 consistency check (Stage 2) ── after M4: turn logs + replays through createEngineFactory ──▶ pitch numbers
T-CM8 conversation benchmark (Stage 2) ── after M4: PriMock57/Fareez + VIP logs, T-CM7 helpers ──▶ "VIP vs. human SP" chart
T-CM11 LLM brain (Stage 1, D-CM16) ── schema + prompt + createBrain with FakeLlmClient ──▶ T-CM2 S1.2c brain guard ──▶ DIRECTOR=llm (never blocks M4; DIRECTOR=rules is the fallback)
T-CM11 Reflector (Stage 2, D-CM15) ── after M4 + T-CM2 Stage-2 Reflection guards ──▶ DIRECTOR=hybrid
T-CM10 pipeline A (experimental) ── spike after T-CM4 S1.1 ──▶ seam after T-CM4 S1.3 ──▶ real engine after T-CM2 S1.5b + T-CM3 S1.4b ──▶ A/B report
T-CM9 ElevenLabs TTS (Stage 2) ── after M4: T-CM4's provider module + budget/account ──▶ TTS_PROVIDER=elevenlabs, A/B latency + voice quality
```

| Task | Starts now with | Blocks on | Hands over |
|---|---|---|---|
| T-CM2 | case files, shared types, own stubs | nothing (demo-script questions from T-CM6 S1.1b for the analyzer table) | skeleton first (S1.0, with real `findRepoRoot`, `loadEngineConfig`, `createLlmClient` no-op), then `createEngineFactory`, `FileCaseRepository`, `createTurnLogger`, `toCaseSummary`, `TemplateSpeaker` |
| T-CM3 | shared types, hand-built `SpeakerContext` fixtures, its own `FakeLlmClient` | nothing (integration needs T-CM2's engine) | `personaDeps()`, `createOpenAiLlmClient`, `FakeLlmClient` |
| T-CM4 | `fakeEngineFactory` (directly), raw JSON case loading, local `livekit-server --dev` | voice-dev budget from the human (S1.0); `createEncounter` for S1.3 | running agent; `ENGINE=real` once T-CM2 works |
| T-CM5 | `fakeEngineFactory` in the server (directly, then via `createEncounter`), fixtures in the web tests | T-CM4's agent for voice mode only | server + web app |
| T-CM6 | `fakeEngineFactory` + shared types (Encounter), brew, `.env.example`, runbook | the others for integration checks | `createEncounter` + `buildTurnLogLine` (S1.0), demo script, `npm run demo`, runbook, backup video (not needed for now, D-CM36) |
| T-CM7 (Stage 2) | after M4 | stable `TurnLogLine` (§3) + markup (§5), T-CM2's engine | `npm run eval -w @vip/engine`, report + summary numbers |
| T-CM8 (Stage 2) | after M4 | stable `TurnLogLine` (§3), T-CM7's metric helpers (jargon list, sentence count) | `npm run benchmark -w @vip/engine`, report + pitch chart |
| T-CM10 (Stage 1, experimental) | spike with the fake engine (`externalSpeaker`) once T-CM4 S1.1 runs | T-CM4 S1.3 seam; T-CM2 S1.5b; T-CM3 S1.4b; budget (human) | `pipeline: "realtime"` per session, A/B report → demo choice |
| T-CM11 Stage 1 (brain, after M2) | schema + parser + prompt with fakes once the shared types exist (§5 0.1.5, merged) | M2 (real engine in the CLI); T-CM2 S1.2c (brain guard + fallback); T-CM3 `FakeLlmClient`; a human yes for the paid latency / scenario probe | `createBrain` in `defaultDeps()`; `DIRECTOR=llm` works; proposed `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS` |
| T-CM11 Stage 2 (Reflector, D-CM15) | after M4 | T-CM2 Stage-2 Reflection guards; T-CM3 `FakeLlmClient`; a human yes for the paid check | `createReflector`; `DIRECTOR=hybrid` works; proposed `REFLECTOR_MODEL` |
| T-CM9 (Stage 2) | after M4 | T-CM4's provider module (`TtsAdapter`), an ElevenLabs account + key + budget (human), voice choice per persona | `TTS_PROVIDER=elevenlabs` works; A/B note (latency, quality, cost) |

## 5. Milestones

Submission: **Sun 2026-11-29 10:00**. Milestones in order:

| M | What works | Who |
|---|---|---|
| M0 | Revised plan read, tasks claimed, T-CM2 skeleton pushed; T-CM6 Encounter on main | all |
| M1v | **Voice slice:** local LiveKit + token script + Playground/minimal page → STT → fake engine → per-reply emotional TTS → audio; `firstAudioMs` logged **with the per-hop numbers the voice side can measure (endpointing, STT, TTS first audio; §9 "Latency tracking") and the first row of `docs/build/latency-baseline.md`** | T-CM4 alone |
| M1 | **Text loop** with the fake engine: web → server text mode → SSE → web | T-CM5 alone |
| M2 | Real engine in the CLI with `SPEAKER=template`; then LlmSpeaker with a fake LLM | T-CM2 (+ T-CM3) |
| M3 | Voice in our web page (T-CM5) with the T-CM4 agent, fake engine | T-CM4 + T-CM5 |
| M4 (H-10 targets, D-CM17: p50 `firstAudioMs` <= 2.0 s rules / <= 2.5 s brain) | Voice + real engine (`ENGINE=real`, `SPEAKER=template`, then `llm` after a human yes); firstAudioMs per turn in the logs **and per-hop numbers (`npm run latency`) for real engine `rules` and `llm`, recorded in `docs/build/latency-baseline.md`**; one-laptop `npm run demo` | all, checked by T-CM6 |
| M5 | Two personas of one case demoable back to back; runbook rehearsed. ~~Backup video recorded (T-S12)~~: not needed for now (D-CM36, #12 closed as not planned) | all, checked by T-CM6 |

Stage 2 work starts only after M4 is green.

## 6. Environment variables

All in `.env` at the repo root (gitignored); `.env.example` (T-CM6) lists them with placeholders. *(Superseded by D-CM96 / #210, kept: non-secret settings are in the committed [`.env.shared`](../../.env.shared), documented inline, which is the authoritative list with the demo values; `.env` holds only secrets and `VIP_WHO`; precedence process env > `.env` > `.env.shared` via `@vip/shared/loadEnv`, with a warning naming any key a local `.env` overrides. Variables missing from the table below, see `.env.shared` and [STARTUP.md](../../STARTUP.md): `VIP_MODE`, `VIP_STUDENT`, `MAX_ENDPOINTING_MS_CAP` (demo 1000), `STT_VAD_SILENCE_MS` (demo 200), `REACTION_FILLERS` (`off`/`early`/`lead-in`), `FILLER_SLOW_MS` (default 1500 since D-CM105, was 800), `TURN_DETECTOR`, `AVATAR`, `ANAM_API_KEY`, `ANAM_AVATAR_ID` / `ANAM_*`, `CASE_FACTORY`, `CASE_FACTORY_LIVE` (shared 1), `CASE_FACTORY_MAX_USD` (shared 0.25), `CASE_FACTORY_MAX_USD_TOTAL` (shared 1.0), `VIP_WHO`. The "default" column gives code defaults; the shared demo values differ for `VAD_MIN_SILENCE_MS` (300) and `ALLOW_DEBUG` (true; the start scripts also force it on, D-MN8).)*
The browser never sees any of them.

`npm run env:reset` rebuilds `.env` from `.env.example` (new defaults) but keeps keys/secrets/`LIVEKIT_URL` and `--keep VAR,...`; old file saved as `.env.bak`; `--dry-run` lists names only (#144).

**Paths:** `npm run dev -w <workspace>` runs inside that workspace folder (e.g. `apps/agent`), not the repo root. So
agent, server and CLI load the env with `dotenv.config({ path: join(findRepoRoot(), ".env") })` (never
`import "dotenv/config"`), and `loadEngineConfig` resolves relative `CASES_DIR` / `VIP_LOG_DIR` against the repo root
(found by walking up to the `package.json` with `"workspaces"`; both from `@vip/engine`, T-CM2 S1.0).

| Var | Used by | Default / example |
|---|---|---|
| `OPENAI_API_KEY` | agent, server (text mode), engine live tests | — |
| `LIVEKIT_URL` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | agent, server, token script | local dev: `ws://localhost:7880`, `devkey`, `secret` |
| `ENGINE` | agent, server | `fake` \| `real` (default `real`, D-CM46; `fake` = keyword mock for try-out/offline CI) |
| `SPEAKER` | engine (`loadEngineConfig` → `EngineConfig.speaker`) | `llm` (default, D-CM46; paid with `LLM_MODE=live`) \| `template` (free; tests pin it) |
| `SPEAKER_MODEL` | engine | `gpt-5.4-mini` (candidates: `gpt-5.4-nano`, `gpt-4.1-mini`, **`gpt-6-luna`, `gpt-6.1-terra` with `reasoning: "none"` (D-CM17)**; the one T-CM3 S1.7 probe decides). **Model shutdowns (OpenAI deprecations page, research 15): `gpt-5-nano` / `gpt-5-mini` 2026-12-11; `gpt-4.1*` 2027-01-14; `gpt-4o-mini-tts` 2027-01-06; `gpt-4o-transcribe` 2027-02-26 — fine for the weekend, but use live model ids in the probe and don't build on the old ones.** |
| `LLM_MODE` | engine (`loadEngineConfig` → `EngineConfig.llmMode`, D-CM21) | `live` (default, D-CM46; paid, needs `OPENAI_API_KEY`) \| `replay` (free, dev/tests, pinned by every vitest project via `vitest.pin.ts`: `ReplayLlmClient`, phrase bank `cases/phrases/` + labelled lines, free, deterministic with `seed`) \| `fake` (scripted, unit tests). With `ENGINE=real` the LLM side costs nothing in `replay` (STT/TTS still cost in voice mode) |
| `DIRECTOR` | engine (`loadEngineConfig` → `EngineConfig.director`) | `llm` (default, D-CM46 / D-CM39, #81: brain + hard case rules; `BRAIN_MODEL` defaults to `gpt-5.4-mini`; paid with `LLM_MODE=live`) \| `rules` (no LLM in the Director; also the brain fallback; tests pin it) \| `hybrid` (**Stage 2**, D-CM15) |
| `BRAIN_MODEL` · `BRAIN_TIMEOUT_MS` | engine, `DIRECTOR=llm` (T-CM11, Stage 1; `BRAIN_MODEL` defaults to `gpt-5.4-mini` when `DIRECTOR=llm`, #81) | small fast model with `reasoning: "none"`; ~~set after the probe~~ *probe P1 (`latency-baseline.md` "P1 brain", #57): `gpt-5.4-mini` brainMs p50 1183 / p95 1686 ms, 13/28 calls over 1200 ms (fallback), 4/28 schema rejections; D-CM39 sets `BRAIN_MODEL=gpt-5.4-mini` and `BRAIN_TIMEOUT_MS` ~2000 in `.env.example` (#15, LM; superseded: `.env.example` and the code defaults are `gpt-5.4-mini` / 2500 now, D-CM46)* *(#80: `.env.example` and the code default `DEFAULT_BRAIN_TIMEOUT_MS` are 2500 now)* (§10; earlier candidates `gpt-6-luna`, `gpt-6.1-terra`) · `2500` (code default since #80 / D-CM46; was 1200 per D-CM17, 1500 before: research 15 — a brain slower than ~1 s costs more than the fallback, a timeout pays the whole wait; set ~p85 of the brain's first-key time from the probe; timeout → rule Director for the turn) |
| `LLM_KEEPALIVE_MS` | engine (`llm/keepAlive.ts`, #83) | `60000` (idle keep-alive of the LLM HTTP connection; `0` = Node default 4 s, so every turn pays a new TLS handshake) |
| `LLM_WARMUP` | agent via engine `createLlmWarmupFor` (`llm/warmup.ts`, #83) | on (`0` / `false` / `off` = off). Free zero-token `GET /v1/models/<model>` on the keep-alive pool at session start and when the student starts speaking (cascade), ≤ 1 per 15 s, never blocks a turn, failures logged as `llm_warmup_failed:<name>`; `LLM_MODE=live` only |
| `BRAIN_EARLY_RESOLVE` | engine `createBrain` (`brain/early.ts`, #83) | on (`0` / `false` / `off` = off). Resolves the brain decision when the top-level `reason` key starts (keys in prompt order; else the full JSON is parsed as before); same #80 parser; event `brain_early` (§3 0.2.14); the stream is drained afterwards so usage is still recorded; a key written after `reason` is logged `brain_early_mismatch:<keys>`; never in `LLM_MODE=replay` |
| `ORDER_SPEECH` | server, agent (`orderSpeechFromEnv` → `createEncounter({orderDetection})`, #135) | on (`0` / `false` / `off` / `no` = off). On: the diagnostic orders the brain hears in the student's words (`TurnPlan.orders`, `DIRECTOR=llm` only) are placed after the turn, `diagnostic_result` follows without a client order. Off: only the menu (`POST …/order`, `vip.control order`) places orders. Since §5 0.2.4 the engine reads it too (`loadEngineConfig` → `EngineConfig.orderSpeech: false`): off also removes the orders from the plan, so the patient neither asks back ("An X-ray of what, doctor?") nor acknowledges a test |
| `BRAIN_REASONING` | engine `createBrain` (#105 arm B) | unset = model default (`none`); `none`/`low`/`medium` overrides the brain's reasoning effort |
| `SLOW_BRAIN`, `SLOW_BRAIN_MODEL`, `SLOW_BRAIN_REASONING`, `SLOW_BRAIN_EVERY`, `SLOW_BRAIN_TIMEOUT_MS` | engine `slowbrain/` (#105 arms C1/C2) | `off` (default) / `on`; model default = `BRAIN_MODEL` (`gpt-5.4` for C2, priced in `pricing.ts`); reasoning `medium`; every `3` turns; budget `20000` ms. Async plan (mood target, one note, improvised details; avoid phrases dropped in #159, the anti-repeat list covers them) off the critical path, injected after the cached prefix; never touches lie stance, releases, gates or ICE. Text runner: a call started after turn t is awaited before turn t+2 (deterministic, latency logged separately as `director.slowBrain.latencyMs`); live voice: fire-and-forget; a plan more than 3 turns late is dropped (#159) |
| `SPEAKER_ANTI_REPEAT` | engine (#105 arm D) | `off` (default) / `on`: the patient's most repeated 3/4-grams so far go to the speaker as "avoid these" (no LLM) |
| `SPECULATIVE_SPEAKER` | engine (#218) | `off` (default) / `on`: with `DIRECTOR=llm`, the speaker starts on the rule plan while the brain decides; the reply is kept only when the final speaker request is identical, else dropped unread and the speaker runs again (one extra call on miss turns) |
| `SPECULATIVE_SPEAKER_STRICTNESS` | engine (#218) | `neutral-direction-ignored` (default: a `neutral` brain direction does not count) / `strict` (any kept brain direction is a miss) |
| `ANALYZER_MODEL` · `ANALYZER_TIMEOUT_MS` | engine (`DIRECTOR=hybrid`; **Stage 2 since D-CM16**, was Stage 1 under D-CM15) | small fast model, set after the probe (§10; unset with `hybrid` = rules only) · `350` |
| `REFLECTOR_MODEL` | engine, `DIRECTOR=hybrid` (T-CM11 Stage 2) | bigger model, proposed by T-CM11's check (unset = no Reflector) |
| `VOICE_PIPELINE` | agent (default when the token has no `pipeline`) | `cascade` (B) \| `realtime` (A, T-CM10) |
| `REALTIME_MODEL` · `REALTIME_GATING` | agent, pipeline A | `gpt-realtime` (plugin default) · `gated` \| `open` (comparison only) |
| `REALTIME_TRANSCRIBE_MODEL` | agent, pipeline A | `gpt-4o-mini-transcribe` (input transcription model) |
| `TURN_MODEL_CHECK` | agent (#155) | unset = on: `dev`/`start` exit with one line `` turn-detector model missing: run `npm run agent:models` `` if the model files are missing; `off` skips the check (escape hatch if it ever misfires) |
| `TURN_MODEL_OFFLINE` | agent (#164) | unset = on: when the check passes, the worker writes the revision-less tokenizer cache entry (`<transformers>/.cache/livekit/turn-detector/tokenizer_config.json`) so the inference process starts without huggingface.co; `off` = library default (start asks huggingface.co; offline it crashes, on hanging Wi-Fi it waits). Skipped with `TURN_MODEL_CHECK=off`. The worker registers only the en text EOU runner (the agent uses `EnglishModel`) |
| `ENDPOINT_FLOOR_MS` | agent | `300` (endpointing floor in ms; decimal integer 200–5000; invalid values warn and use 300) |
| `INTERRUPTION_MIN_WORDS` | agent (#58) | `2` (words the student must say before the patient stops talking; integer 0–5; `0` = any speech interrupts; keeps a lone noise word or "mhm" from cutting the patient off) |
| `TTS_PER_SENTENCE` | agent (#75) | `0` (`1` = cascade synthesizes every sentence with its own request and tag-aware instructions from `PatientReply.segments`, prefetched, frames in order, each sentence's first frame carries its text as a LiveKit timed transcript for the web transcript and commit (#92); off until a live listen check confirms it) |
| `STT_PROVIDER` · `TTS_PROVIDER` | agent (`createVoiceProviders`, §9) | `openai` · `openai` (Stage 2: `elevenlabs`, T-CM9) |
| `STT_MODEL` · `TTS_MODEL` | agent | `gpt-4o-transcribe` · `gpt-4o-mini-tts` (model of the selected provider) |
| `STT_JUNK_FILTER` | agent, cascade (#98) | `1` (drop junk final transcripts before the engine: no letters/digits `");`, no Latin letters, code-like, only noise sounds "Uh"/"Phew", subtitle outros "Thanks for watching"; logs `stt_dropped:<reason>` in the agent log and on the next turn log line; typed `lk.chat` never filtered; `0` = off; invalid warns, stays on) |
| `STT_NOISE_REDUCTION` | agent, OpenAI STT (#98) | `near_field` (OpenAI input noise reduction; headset / close mic) \| `far_field` (laptop or room mic) \| `off`; invalid warns and uses `near_field` |
| `STT_PROMPT` | agent, OpenAI STT (#98) | unset/`off` = none (default; the prompt got echoed on near-silence); `1` = short history-taking prompt (`DEFAULT_STT_PROMPT`, `providers/openai.ts`); text = custom prompt (never sent for `gpt-realtime-whisper`); an echo of the active prompt is dropped as `stt_dropped:prompt_echo` |
| `STT_VAD_THRESHOLD` | agent, OpenAI STT (#98) | unset (plugin server VAD: threshold 0.5, prefix 600 ms, silence 350 ms); 0.0–1.0 replaces only the threshold; higher = louder speech needed before audio is transcribed; invalid warns, 0.5 |
| `VAD_ACTIVATION_THRESHOLD` · `VAD_MIN_SPEECH_MS` · `VAD_MIN_SILENCE_MS` | agent, Silero VAD (#98, all pipelines) | `0.5` (0.1–0.95) · `50` (0–1000 ms) · `550` (100–3000 ms): the plugin defaults; barge-in and turn start/end, not what the STT transcribes; invalid warns and uses the default |
| `ELEVEN_API_KEY` | agent, only with `TTS_PROVIDER=elevenlabs` (Stage 2) | — (name read by the LiveKit plugin) |
| `CASES_DIR` · `VIP_LOG_DIR` | engine, server, agent | `cases` · `logs` (relative = to the repo root) |
| `PORT` · `WEB_ORIGIN` | server | `8787` · `http://localhost:5173` |
| `ALLOW_DEBUG` | server, agent (via `loadEngineConfig` → `createEncounter({allowDebug})`) | `false` (unset); `true` for development / the tutor moment. When false: server forces `debug=false` (text sessions + `DispatchMetadata`), agent ignores `set_debug`. Not a security boundary (§8) |
| `VIP_LIVE` | tests | unset; `1` enables live tests (`npm run test:live`, human "yes" first) |

## 7. Run commands (target state)

*(2026-11-29: the primary start is `./start.sh [free|voice|full]` / `npm start` / `npm run session` with `VIP_MODE` and a paid confirmation ([STARTUP.md](../../STARTUP.md), D-RM4, D-CM100); `npm run demo` below is the legacy path without a mode or prompt, kept.)*

```bash
npm ci                                        # after every pull (NOT npm install, see §8)
npm run agent:models                          # after every npm ci: turn-detector model files (#155; npm ci wipes the tokenizer)
npm run check                                 # typecheck + tests + web leakcheck (#56; no paid calls)
npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer   # CLI, SPEAKER=template is free
livekit-server --dev                          # local LiveKit (brew install livekit; T-CM6 install script)
npm run token -w @vip/agent -- --case angina-stable-001 --persona P-downplayer   # voice slice: token + dispatch (T-CM4)
npm run dev -w @vip/agent                     # LiveKit worker (needs npm run agent:models after every npm ci, #155)
npm run dev -w @vip/server                    # http://localhost:8787/api/health (T-CM5)
npm run dev -w @vip/web                       # http://localhost:5173 (Vite proxies /api → :8787)
npm run demo                                  # T-CM6: livekit-server + server + agent + web in one terminal (concurrently)
npm run latency [-- --csv --by pipeline,persona]   # T-CM6: p50/p95/max per hop from logs/**/*.jsonl (§9 "Latency tracking")
npm run latency:brain                         # brain-only latency probe (scripts/latency-probe/brain.ts; PAID, human yes first, BUDGET line)
npm run usage                                 # cost tracking from coordination/usage.jsonl (CLAUDE.md §4 "Usage tracking")
```

## 8. Conventions

- **Branch per task:** `t-cm2-engine`, `t-cm3-persona`, `t-cm4-voice`, `t-cm5-web`, `t-cm6-demo`; merge to `main` at every working checkpoint (`main` must run).
- **Claim first:** assign yourself on the task's GitHub issue + label `status:doing` ([issues](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues), CLAUDE.md §2.2), then code. Post each checkpoint's plan as an issue comment.
- **Stage 1 first:** work the Stage-1 checkpoints in order; Stage 2 only after M4 (§5). Each checkpoint is ≤ 1 h and has its own ✔.
- **Plan each checkpoint before coding:** every checkpoint starts with a fine-grained planning step. Write down
  (as an issue comment, see CLAUDE.md §5): the files you will create or change, the
  functions/classes with signatures, the tests you will write first, the library check (which existing dep or
  npm package covers it, CLAUDE.md §4), and risks / open questions. Get an OK from your human (subagents: from the
  coordinating session) before implementing. Re-plan when the checkpoint turns out bigger than ~1 h.
- **UI iteration loop (T-CM5 §7.1):** every UI checkpoint ends with a fixed number of build → render (Playwright
  screenshots) → try out (scripted scenario, fake engine, voice via dev-only fixture replay) → improve cycles (N = 3,
  top 3 fixes each, no paid calls), then a report on the issue. Playwright 1.65.1 is installed in `apps/web`; after
  `npm ci` run `npx -w @vip/web playwright install chromium` once per machine.
- **Folders:** only touch the folders your brief owns; shared touchpoints in §3 are announced in MESSAGES first.
- **Contracts (D-CM9):** types in `packages/shared/src` are normative, owned by CM. **Additive** changes (new optional
  field, new type/constant, new union member consumers may ignore): make them yourself — patch-bump the section in
  CONTRACTS.md, add a changelog line, keep `npm run check` green, then post `→ CM` in MESSAGES. **Breaking** changes:
  ask `→ CM` first and wait for the OK.
- **Contract suite:** both engines must pass `runEngineContract` (`@vip/shared/testing/contract`); change the suite only
  as a contract change (it asserts stages and refs, not wording).
- **Dependencies and the lockfile:** all Stage-1 libraries are installed (`docs/reference-links.md`). npm 11.6 drops
  the platform entries of `rolldown` / `lightningcss` from `package-lock.json` on any `npm install` (vitest then fails
  with "Cannot find native binding"). Therefore:
  - after a pull: `npm ci` (never plain `npm install`);
  - to add a dependency (Stage 2): `npx -y npm@12.2.3 install -E -w <workspace> <pkg>@<exact-version> --package-lock-only --ignore-scripts`, then `npm ci`, then `npm run check`; commit `package.json` + `package-lock.json` together and push at once;
  - **on a `package-lock.json` merge conflict:** take main's lockfile (`git checkout --ours package-lock.json` while rebasing onto main / `git pull --rebase`; `git checkout --theirs package-lock.json` when merging main into your branch), re-run the add-dependency command for your own additions only (if any), `npm ci`, `npm run check`, commit. Never hand-merge the lockfile.
  - **guard:** the root `preinstall` script (`scripts/check-npm.mjs`) refuses a plain `npm install` run with npm < 12
    (`npm ci` and the lock-only npm 12 command are unaffected);
  - **recovery** — vitest/vite fail with "Cannot find native binding": `git checkout origin/main -- package-lock.json && npm ci`
    (then re-add your own dependency with the command above, if you had one).
- **Tests:** vitest in each package's `test/`; every bug found gets a regression test. Default `npm test` **never** calls OpenAI or LiveKit (fakes: `@vip/shared/testing`, inline fake `LlmClient`s, `SPEAKER=template`). Live tests: `describe.skipIf(!process.env.VIP_LIVE)`, run only after the human said yes.
- **No paid calls** without the human's explicit yes (CLAUDE.md §4 "Paid calls"; keys and voice-dev budget come with #16). Estimate cost first. Voice dev (STT/TTS
  on every spoken turn) needs a voice-dev budget from the human before the first live run (T-CM4 S1.0).
- **Debug is not a security boundary.** `debug` is requested by the client (`CreateSessionRequest.debug`,
  `vip.control set_debug`), and whatever the server or agent sends reaches the browser. `ALLOW_DEBUG=false` only keeps
  tutor data out of normal sessions; real tutor access would need authentication (out of scope). The Encounter is the
  one place that gates `turn_debug` / snapshots; `PersonaSummary.style` is shown only in tutor mode.
- **Forward-compatible parsers.** Every receiver of `vip.control`, `vip.state` or SSE `TextTurnEvent`s ignores (and
  logs) an unknown `type`, with one test each, so new message types can be added without breaking older peers.
- **Library first:** before writing a module, check existing deps, then npm. Each brief lists libraries as *installed* or *stage 2*; record choices in [`docs/reference-links.md`](../reference-links.md). Use docs for the pinned version.
- **Docstrings:** JSDoc on every function (description, `@param`, `@returns`).
- **Done:** one definition, CLAUDE.md §4 "Done means" (brief's acceptance criteria, `npm run check` green, issue + status file updated, MESSAGES line if others are affected, pushed).

## 9. Extension points (stage 2+)

Everything sits behind a narrow interface from `packages/shared`, so later parts are added, not rewired
(CLAUDE.md §4 "Modular, extensible by design"). Before merging, ask: "could we add X later without changing this?"

**Embodiment / live avatar.** LiveKit Agents 1.11 ships `voice/avatar` (`AvatarSession`, `DataStreamAudioOutput`;
`node_modules/@livekit/agents/dist/voice/avatar/*.d.ts`). An avatar plugin's `AvatarSession.start(agentSession, room)`
(called **before** `session.start`) replaces the session's audio output with a `DataStreamAudioOutput` to the avatar
worker; the worker joins the room as its own participant (attribute `lk.publish_on_behalf` = agent identity,
`PARTICIPANT_ROLES.avatarAttribute`), takes the agent's audio and publishes video plus lip-synced audio. Rules that
keep this possible:
- **T-CM4:** patient audio goes only through `AgentSession`'s standard audio output (`session.output.audio`) — no custom
  track publishing, no bypass. Then starting an `AvatarSession` before `session.start` needs no other agent change.
- **Emotion** reaches any embodiment only via `vip.state` `patient_emotion {turn, emotion, intensity, at}` (no ids).
- **T-CM5:** the patient is rendered only by one swappable `PatientView({emotion, avatarTrack?})`. Stage 1: the SVG face
  from `patient_emotion`; later: a `<VideoTrack>` of the avatar participant if one is present (detected by the
  attribute / participant kind), else the face.

Further extension points:
- **Encounter (`createEncounter`, `encounter.ts`):** the one session layer between transports and the engine. A new
  transport (e.g. a phone bridge) is one more adapter; a new in-process consumer subscribes with `encounter.on(…)`.
- **Providers:** STT/TTS behind the LiveKit plugins, the Speaker LLM behind `LlmClient` (D-CM3) — swap vendors in one
  place. LLM clients are built only by `createLlmClient(config)` (no-op for `SPEAKER=template`).

**Voice pipelines — A and B side by side (D-CM14).** OD-1 is tried both ways: **B cascade** (STT → engine → TTS,
T-CM4, default) and **A speech-to-speech** (OpenAI Realtime, T-CM10). Same worker, same Encounter, same engine, same
web app; only `apps/agent/src/pipelines/<name>/` differs (`VoicePipelineImpl`, chosen per session via
`CreateSessionRequest.pipeline` → `DispatchMetadata.pipeline`, else `VOICE_PIPELINE`). In A the **Director still
decides**: the engine runs with `externalSpeaker`, the realtime model gets only `speakerPrompt` (rendered from
`SpeakerContext`), and the heard transcript is committed back exactly like in B, so `SessionState` (what is already
revealed) feeds the next plan. Without `{F-id}` markers, commit matches releases on the heard text and logs
`leak_suspect` for unreleased facts (CONTRACTS §5 0.1.3). A further pipeline = one more folder.

**Voice providers — switching to ElevenLabs later (D-CM13).** Stage 1 runs OpenAI STT/TTS only, but the build must let
us switch TTS (and STT) to **ElevenLabs** by adding one adapter file and setting an env var — no change to the engine,
the Encounter, the server, the web app or the case files' meaning. Stage-1 rules (T-CM4 owns them, T-CM3 keeps the
engine side neutral):
- **One provider module in the agent:** `apps/agent/src/providers/` with `types.ts` (`TtsAdapter`, `SttFactory`),
  `openai.ts` (the Stage-1 adapter) and `index.ts` (`createVoiceProviders(env)` picks by `TTS_PROVIDER` /
  `STT_PROVIDER`, default `openai`; unknown name → startup error). **No `@livekit/agents-plugin-openai` STT/TTS import
  anywhere else** (the placeholder LLM is the only other plugin use). `ttsNode` only calls
  `ttsAdapter.forReply(reply)`; `main.ts` only calls `stt.create()`.
- **`TtsAdapter` (agent-internal, LiveKit types, so not in `packages/shared`):**
  `{ name: string; model: string; forReply(reply: PatientReply, voice: VoiceProfile): tts.TTS; input: "text" | "segments" }`.
  It may cache TTS instances (OpenAI: per voice+instructions+speed; ElevenLabs: one instance + `updateOptions({voiceSettings})`).
  `name`/`model` go into the Encounter's `models.tts` and so into every `TurnLogLine`.
- **Provider-neutral inputs only:** an adapter reads `reply.plan.affect` / `plan.rapport` (provider-neutral, already in
  `TurnPlan`), `VoiceProfile` (`speed`, `allowedTags`) and optionally `reply.segments` (per-sentence tags, Stage 2).
  `PatientReply.tts.instructions` is the **OpenAI adapter's** input (from `VoiceStyler`); other adapters ignore it and
  map affect themselves (ElevenLabs: affect → `voiceSettings {stability, style, speed}`, tags → inline `[sighs]`).
- **Voice ids are per provider:** `ttsVoiceId` in the cases is an OpenAI voice name. ElevenLabs voices come from a
  per-provider voice map (Stage 2, T-CM9: additive optional `personality.voice.providerVoices {elevenlabs: "<id>"}` in
  §1, fallback: a map in the adapter keyed by persona id). Never reinterpret `ttsVoiceId` as another provider's id.
- **Heard text:** the commit path (`conversation_item_added` → `encounter.commit`) must not assume OpenAI's estimated
  truncation; with ElevenLabs' word alignment (`syncAlignment`) the same code gets a more exact `heardText` for free.
- **Test seam:** `apps/agent/test/providers.test.ts` runs every registered adapter against a fake `PatientReply`
  (no network: construct only, assert options); adding ElevenLabs = adding it to that list.
- Verified 2026-11-28: `@livekit/agents-plugin-elevenlabs` **1.11.0** exists (same version as our agents packages), has
  `voiceSettings {stability, similarity_boost, style, speed}`, `updateOptions({voiceId, voiceSettings, model})`, models
  incl. `eleven_flash_v2_5`, `eleven_turbo_v2_5`, `eleven_v4_turbo`, word alignment (`syncAlignment`), key from
  `ELEVEN_API_KEY`. Not installed in Stage 1. Open risks for T-CM9: inline-tag passthrough (research 11) and
  v3/v4 models going through the text-to-dialogue API (latency).
- STT: the same pattern (`SttFactory`); ElevenLabs Scribe or Deepgram later, behind the LiveKit STT plugin.
- **Latency is not paid for the split:** content (engine) and voice (TTS) run in the **same agent process**; the seam
  is a function call plus a stream, no network hop or queue. Every stage streams into the next: Speaker tokens →
  markup stripped per delta → sentence tokenizer → TTS starts on the **first sentence** while the LLM is still
  writing. Rules for every adapter: never buffer the whole reply; build or update the TTS **before** the first text
  arrives (from `plan.affect`, known when `encounter.turn()` resolves); streaming providers (ElevenLabs) get the text
  stream directly, non-streaming ones (OpenAI) sentence by sentence, so the first sentence stays ≤ 8 words (T-CM3).
  `firstAudioMs` is logged per turn with `models.tts`, so every provider is measured against the same target
  (H-10: <= 2.0 s p50 rules / <= 2.5 s with the brain since D-CM17; ~1.3 s = stretch).
- **Latency tracking per hop (planned 2026-11-28, from M1v on).** Goal: baselines from the first working voice turn, so
  every later change (model, prompt, endpointing, TTS provider, pipeline) is compared against numbers, not feel.
  - **One timestamp model.** All marks are ms since **t0** = end of student speech (voice: `user_state_changed`
    speaking → listening; text / CLI: request arrival). Types: `TurnLatency.marks` (`LatencyMarkName`) plus derived hop
    fields (CONTRACTS §2 0.3.3, §3 0.2.5, §5 0.1.6). The Encounter (T-CM6) assembles **one `TurnLatency` per turn** and
    writes it into `TurnLogLine.latency`; it is the only writer. Hops are differences of marks; a mark a pipeline cannot
    see is absent, never guessed.

    | Hop (field) | From mark → to mark | Measured by | Source |
    |---|---|---|---|
    | `endpointingMs` | t0 → `eou` | agent (T-CM4) | LiveKit `metrics_collected` EOU `endOfUtteranceDelay` (turn detector / VAD) |
    | `sttMs` | t0 → `transcriptFinal` | agent | `user_input_transcribed` isFinal (cascade); input transcription done (A) |
    | `handoffMs` | t0 → `brainStart` | Encounter | `turn()` entry time − t0 (transport + queueing) |
    | `brainMs` (+ `director.source` llm/rules/fallback) | `brainStart` → `brainEnd` | engine (T-CM2 wiring, T-CM11 brain) | wall clock around `deps.brain.decide` or the rule Director; `ReplyResult.timings.brainMs` |
    | `guardMs` | `brainEnd` → `guardEnd` | engine (T-CM2) | guard + plan + affect + `SpeakerContext`; `timings.guardMs` |
    | `actorFirstTokenMs` (= `llmFirstTokenMs`) | `actorRequest` → `actorFirstToken` | engine (T-CM3 Speaker) / A: agent | `timings.speakerFirstTokenMs`; pipeline A: Realtime response start |
    | `firstSentenceMs` | `actorRequest` → `firstSentenceReady` | Encounter | wrapped `reply.text` + sentence splitter (first sentence ≤ 8 words, see above) |
    | `ttsFirstAudioMs` | `ttsRequest` → `ttsFirstAudio` | agent | LiveKit TTS metrics `ttfb` (cascade only) |
    | `firstAudioMs` | t0 → `firstAudio` | agent (voice) / Encounter (text: first delta) | `agent_state_changed` → speaking; the H-10 number, target <= 2.0 s (rules) / <= 2.5 s (brain), D-CM17; ~1.3 s stretch |
    | `totalMs` | t0 → `replyEnd` | Encounter | Speaker stream end |

    Pipeline A (realtime) fills `eou`/`transcriptFinal` if the Realtime API exposes them, `brainMs`, `guardMs`,
    `actorFirstTokenMs`, `firstAudioMs`; no `ttsRequest`/`ttsFirstAudio` (speech-to-speech). Text mode fills only engine
    hops, `firstAudioMs` = first text delta, `totalMs`. The gap between the sum of hops and `firstAudioMs` is reported as
    "unaccounted" (buffering, playout), so a missing hop is visible instead of hidden.
  - **Report tool `npm run latency`** (T-CM6; `scripts/latency.ts` + `scripts/latency.test.ts`, because
    `packages/engine/src/log/` belongs to T-CM2; run with the installed `tsx`). Reads `logs/**/*.jsonl` (or paths /
    `--since <date>`), prints **p50 / p95 / max / n** per hop and end-to-end (`firstAudioMs`, `totalMs`), grouped by
    `pipeline` (cascade / realtime / text), director (`director.source`: rules / llm / fallback; absent = rules), persona
    and model set (`models`); `--by <field,…>` picks the grouping, `--csv` prints a CSV. Percentiles: a ~10-line
    nearest-rank helper (no new dependency; `simple-statistics` is not installed and not justified for two functions; if
    the helper grows, add it via the lockfile rule §8 and record it in `docs/reference-links.md`). Turn 0 (opener) is
    reported separately; lines without `latency` are skipped and counted.
  - **Baseline protocol.** Fixed script = the 10 questions of the RUNBOOK "Demo script" (T-CM6 S1.1b), angina /
    P-downplayer first, then a second persona. Order: (1) fake engine, text (engine hops ≈ 0, proves the plumbing); (2)
    fake engine, voice (M1v: endpointing, STT, TTS, `firstAudioMs` without LLM cost); (3) real engine `DIRECTOR=rules`,
    `SPEAKER=template` then `llm` (after the human's yes); (4) `DIRECTOR=llm` ~~after the brain latency probe~~ *(probe P1 ran, #57: `latency-baseline.md` "P1 brain", raw runs in `docs/build/benchmark-runs/`; `.env.example` flips to `DIRECTOR=llm` after D-CM39's timeout fix + one check run, #15)* (§10; this
    run doubles as the probe's scenario); (5) pipeline A with the same script (T-CM10 S1.4). Each run: `npm run latency`
    output pasted into **`docs/build/latency-baseline.md`** (template there: one table per run with the run id, date, git
    SHA, pipeline, director, `BRAIN_MODEL`, `SPEAKER` model, TTS/STT model, headset/network, n turns, p50/p95/max per hop)
    and a one-line summary in the author's `coordination/status/<name>.md`. The first complete row of each kind is the
    **baseline**; later optimisations add rows and state the delta against it. No paid run without the usual budget yes.
  - **Debug panel (T-CM5):** tutor mode only (it arrives in `turn_debug`, so student mode never sees it): per turn a
    bar of the hops in order plus the numbers, a running p50/p95 per hop, `brain_fallback` marked.
- **`LlmClient` source (D-CM21):** `createLlmClient` picks `live` / `replay` / `fake` by `EngineConfig.llmMode` (`LLM_MODE`). `ReplayLlmClient` (T-CM3) answers by semantic key from `cases/phrases/<caseId>.phrases.json` (actor) and `cases/student-lines/` (brain), simulated delays for latency tests; Stage 2: `RecordingLlmClient` refreshes the bank from live output.
- **`LlmDirector` (D-CM16, T-CM11, Stage 1):** the brain behind `EngineDeps.brain`; swap the model by `BRAIN_MODEL`, a different brain (another vendor, a rule-based stub, a recorded replay for eval) = another `LlmDirector`. Its output passes the engine guard (hard case rules); it never decides releases alone.
- **`TurnAnalyzer`:** `RuleAnalyzer` (default; fallback + topic-union floor with `DIRECTOR=llm`) or, **Stage 2 since D-CM16**, `HybridAnalyzer` = rules ∥ `LlmAnalyzer` with timeout (D-CM15, `DIRECTOR=hybrid`), same interface; its client from `createLlmClient`. Stage 2: start the LLM analyzer speculatively on interim STT transcripts.
- **`Reflector` (D-CM15, T-CM11; Stage 2 since D-CM16):** the slow brain behind `EngineDeps.reflector`; swap the model by `REFLECTOR_MODEL`, a different brain (another vendor, a rule-based stub, a replay for eval) = another `Reflector`. Its output passes the engine guards; it never decides releases.
- **`Speaker`:** `template` / `llm` via `EngineConfig.speaker` and `EngineDeps.speakers`; more modes = one more entry.
- **`CaseRepository`:** files now → generated cases from a case factory later (stage 2: `FileCaseRepository.reload()`
  or a second `CaseRepository` implementation; callers don't change). Case factory: [T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25).
- **Exam / results (K10):** goes through the **engine host** (agent or server), deterministic lookups from the case file.
  Voice: `vip.control {type:"exam", examId}` — **reserved, not yet in the `VipControlMessage` union** (documented in
  `protocol.ts`); the result comes back as a new `vip.state` event (receivers already ignore unknown types). Text: an HTTP
  endpoint on the server (e.g. `POST /api/sessions/:id/exam`). Engine side: a future optional `PatientEngine.examine?()`
  (additive, not added yet), so palpation pain can feed the Director (`exam:X` triggers). Stage 2: [T-CM13, #21](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21).
- **Debrief / feedback (K13):** consumes `TurnLogLine` (§3) after the session, or live via Encounter `turn_logged` events
  (server-side only); no hook in the hot path; Stage 2: [T-CM14, #22](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22). **Consistency checker (T-CM7), benchmark (T-CM8):** consume `TurnLogLine` offline.
- **Improvisation memory (OD-18):** Stage 1 keeps 40 turns of history in the Speaker context; with `DIRECTOR=hybrid` (Stage 2 since D-CM16) the Reflector's guarded `memory` (D-CM15) carries improvised non-medical details into `SpeakerContext.memory`. Stage 2: rule-based recording of improvised details in state.

## 10. Answered questions and what is still open

Answered 2026-11-28 (clemens): **LiveKit** → local `livekit-server --dev`, no Cloud (D-CM6) · **privacy** → OpenAI
outside the EU is fine for the demo (D-CM7) · **contracts** → CM owns them; additive changes by task owners, breaking
ones need CM's OK (D-CM8 amended by D-CM9) · **no filler audio** *(superseded, kept: thinking-sound fillers exist since #85 / #202 / #213, chosen by topic and mood, D-CM101; the latency target is still measured to the real answer's first audio)*: the latency target (H-10; ~1.3 s originally, <= 2.0 / 2.5 s since D-CM17) is measured to the first
audio of the real answer (`TurnLatency.firstAudioMs`) · **plan revision** → server to T-CM5, voice slice first,
Stage 1/2, T-CM6 (D-CM10).

Still open:

0. **D-CM18 volunteering tuning:** how often non-key facts are volunteered (per `disclosurePolicy`) and whether teaching-point detection by `relevance` / `untruth` / `rapport>=x` is enough; judge in the first M2 gold-set run.

1. **Speaker model:** needs one short paid latency probe (first-token time, ~10 calls per model, a few cents) — T-CM3 asks its human for the yes and runs it.
2. **Tutor view in the pitch:** Stage 1 has only a raw-JSON debug toggle; the full tutor panel is Stage 2. Whether the
   demo laptop runs with `ALLOW_DEBUG=true` for that moment: T-CM6 runbook.
3. **Brain latency and cost (D-CM16, Stage 1):** ~~one short paid latency probe of the `BRAIN_MODEL` candidates (~10 calls per model, a few cents; T-CM11 S1.5) decides the model, whether `BRAIN_TIMEOUT_MS` = 1500 is right, and whether the +0.4–0.8 s estimate (unverified) holds~~ *(superseded by D-CM17, kept)*. **D-CM17: one probe run approved by the human, hard cap $3, `scripts/latency-probe/` (T-CM3 S1.7 owns it; brain + actor candidates with reasoning none vs default and fast mode, STT final delay, TTS first audio; research 15 §6); results into `docs/build/latency-baseline.md`; anything beyond asks again.** It decides `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS` (~p85 of first-key time), STT/TTS choice, and whether `DIRECTOR=llm` is the demo default (only if p50 with brain <= 2.5 s and fallback rate <= 15%). *(Done as probe P1, #57: `docs/build/latency-baseline.md` "P1 brain", raw data in `docs/build/benchmark-runs/`. Result: `gpt-5.4-mini` brainMs p50 1183 / p95 1686 ms, 13/28 calls over 1200 ms, 4/28 schema rejections; `gpt-4.1-mini` too slow, `gpt-4.1-nano` deprecated. **D-CM39:** `BRAIN_TIMEOUT_MS` ~2000, `BRAIN_MODEL=gpt-5.4-mini`, one check run (hard stop $0.10), then flip `DIRECTOR=llm` in `.env.example` (#15, LM); until then `rules` stays the default.)*
3b. *(D-CM15, Stage 2 since D-CM16, kept)* **Analyzer / Reflector latency and cost:** one short paid latency probe of the `ANALYZER_MODEL` candidates (first-token and total time for the structured JSON, ~10 calls per model, a few cents) decides the model and whether 350 ms is reachable; T-CM11 S1.5 does the same for `REFLECTOR_MODEL`. Human yes before any run; `DIRECTOR=hybrid` is the demo default only after the probe. *(Stage 2: not run; the demo default is decided by D-CM39 for `DIRECTOR=llm`, probe P1.)*
4. **Voice-dev budget** (STT/TTS for T-CM4's live runs and the M4/M5 checks): **added later by the human; no live voice runs before** (`<$___>`).
