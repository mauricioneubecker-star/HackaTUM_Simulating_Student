# Contracts

Shared interfaces between components (`CLAUDE.md` §2.4). Every section has a **version**, a
**status** (`DRAFT` = proposal, `AGREED` = others may rely on it) and an **owner**.

All sections are owned by CM (clemens) (D-CM8, amended by D-CM9):

- **Additive (non-breaking) changes** — a new optional field, a new union member that existing consumers may
  ignore, a new type or constant — may be made by the task owner who needs them: edit `packages/shared/src`,
  bump the section version (patch, e.g. 0.1 → 0.1.1), add a changelog line, keep `npm run check` green, then post
  `→ CM` in `MESSAGES.md` (plus `→ all` if others can use it).
- **Breaking changes** — removing/renaming a field, making an optional field required, changing a field's type
  or meaning — need CM's OK **first** (ask in `MESSAGES.md` `→ CM`); then minor bump + changelog + `→ all`.

Normative TypeScript for every section lives in [`packages/shared/src/`](../packages/shared/src/)
(`case.ts` §1 · `protocol.ts` §2 + §4 · `turnlog.ts` §3 · `runtime.ts` + `encounter.ts` §5). Keep
`npx tsc --noEmit -p packages/shared` and `npm test` green when changing them.
Build plan using these contracts: [`docs/build/README.md`](../docs/build/README.md).

---

## §1 Case schema

- **Version:** 0.2.4 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`packages/shared/src/case.ts`](../packages/shared/src/case.ts) · **Test cases:** [`cases/*.case.json`](../cases/) (3 cases × 2 personas, unreviewed) · **Example:** [`docs/vip-design/examples/angina-001.case.json`](../docs/vip-design/examples/angina-001.case.json)
- Format: JSON files, camelCase keys. Runtime validation: Zod schema in `packages/engine/src/cases/` (T-CM2; OD-7 still to confirm).
- Background and rationale: [`docs/vip-design/requirements.md`](../docs/vip-design/requirements.md), [`ideas-backlog.md`](../docs/vip-design/ideas-backlog.md), [research summary](../docs/vip-design/research/README.md).

**Structure.** One case file = shared medical truth + one or more personas, so a second persona (T-S5) doesn't copy the medical part.

```text
CaseFile
├── caseId, schemaVersion "0.2", review "unreviewed" | "reviewed"
├── medical                      [director]  shared by all personas
│   ├── scenario                 setting, task, doorNote, chiefComplaint, learningObjectives, specialty
│   ├── constraints              which personas fit (sex, ageRange)
│   ├── conditions[]             presenting / comorbidity / red_herring / symptom_only / hidden_primary
│   ├── facts[]                  truth, lay, vague, reveal, triggers, keywords, untruth, socrates, bannedTerms
│   ├── pertinentNegatives[]     symptoms the patient explicitly doesn't have
│   ├── exam[]                   region × manoeuvre → finding, reaction, painFact
│   ├── diagnostics              labs, ecg (PTB-XL), imaging (image bank)
│   └── differential[], referencePathRef     [system] debrief only
└── personas[]                   [speaker]
    ├── person                   name, age, sex, biography, tangentTopics, improvisationScope
    ├── personality              behaviour, rules (do/never/examplePhrases), voice (incl. allowedTags), turnTaking, ocean
    ├── opener, mood, innerMonologue, deflections
    ├── ice[]                    idea (= lay theory), concern, expectation, each with reveal/unlock
    ├── factOverrides            persona-specific lay/vague/reveal/untruth for a shared fact
    └── endTriggers[], never[]
```

**Levels.** Each block is typed `Mvp*` → `*` → `Full*`. `MvpCaseFile` is what the Sunday demo needs; `CaseFile` adds Big Five, turn-taking, pain details, imaging, differential; `FullCaseFile` (later) adds provenance, difficulty, bias test, multi-visit.

**Disclosure.** `reveal` uses the team vocabulary `spontaneous · open_question · specific_question · vague_then_full · rapport` (GMA speaking motivation 1 · 2 · 2 · 3 · 4). `triggers` refine it with typed expressions: `open_question`, `empathy_statement`, `summary`, `closing`, `asks_medication_list`, `points_out_discrepancy`, `specific_question:<topic>`, `follow_up:<topic>`, `rapport>=<0..1>`, `exam:<X-id>`. Topics are a fixed list (`QuestionTopic` in the types).

**Untruths (scripted, intended).** `lie` {stated, caughtWhen, onCaught} · `honest_error` {stated, clarifiedWhen} · `contradiction` {statements, resolvedWhen}. Checker and debrief label them as intended, not as bugs.

**What the role-play model gets.** Never the case file. The engine builds a `SpeakerContext` per turn (persona, style rules, mood, affect, released facts as wording only, released ICE, negatives, deflections). Truth, diagnosis, differential and unreleased facts are not in that type, so they can't leak. Since 0.2.1 `SpeakerContext` lives in [`runtime.ts`](../packages/shared/src/runtime.ts) as v0.3 (§5); the v0.2 copy in the case types was removed.

**General rules live in the Speaker prompt template, not in each case:** lay language, short answers, closed world for medical content ("Not that I've noticed"), may improvise only non-medical details and keep them consistent, never the clinician role, never say it's an AI, no dialect or accent markers.

**Validation rules (any implementation must enforce):**
1. IDs unique across conditions, facts and exam, and ICE ids unique **per persona** (D-CM19; the same `I-idea` may repeat across personas); prefixes `D-`, `F-`, `I-`, `X-`, `P-`.
2. `fact.condition`, `exam.painFact` and `factOverrides` keys point to existing IDs.
3. Exactly one condition with role `presenting` or `symptom_only`.
4. `reveal = "vague_then_full"` requires `vague`.
5. Each persona satisfies `medical.constraints` (sex, age range).
6. OCEAN T-scores 20–80; units 0–1.
7. Claude-drafted cases have `review: "unreviewed"`.
8. Every **teaching-point** fact (D-CM18: `relevance === "key"`, or an `untruth`, or a `rapport>=x` trigger, after persona `factOverrides`) whose `reveal` is not `spontaneous` or `open_question` has at least one `specific_question:<t>` or `follow_up:<t>` trigger (otherwise it can never be released). *(Before D-CM18 it applied to every fact; kept.)* Other facts without such a trigger → lint warning (W4), they are brain-decided in `DIRECTOR=llm`.

**Release clarifications (D-CM19):** (1) `reveal` is **optional** for non-teaching facts (still required for teaching points); the rules-only fallback derives it from `disclosurePolicy`: `open` → `open_question`, `guarded` / `minimising` / `concealing` → `specific_question` (never volunteered); the guard enforces legal stage steps for all facts. (2) A spontaneous teaching point (e.g. t2dm `F-fatigue`) may be `volunteered` on turns 0–1. (3) ICE gated by `reveal: "rapport"` or `rapport>=x` are teaching points; other ICE items: the brain decides. (4) `rapport>=x` is always a gate, also inside `untruth.caughtWhen` (gates the other conditions, never fires alone). (5) Non-topic acts in `caughtWhen` (e.g. `empathy_statement`) count only if the fact's topic was raised this turn or the previous one. (6) `relevance: "key"` = must-elicit (diagnosis, severity, safety). (7) `persona.never` deprecated (kept, optional): global rules live in the Speaker prompt template (T-CM3), case-specific ones in `rules.never`. (8) Rule 8 is checked after persona `factOverrides`.

**Release rules note (D-CM18):** teaching points are hard case rules (`reveal` kind vs the brain's `addressedBy`, gates, `caughtWhen`, steps, caps, never `volunteered`); `reveal` / `triggers` of all other facts are hints for the brain and the rules-only fallback (defaults by persona `disclosurePolicy`).

**Lint warnings (reported, not fatal):** W1 persona `rules` / `opener` / `mood` mention a keyword of a non-spontaneous fact (leak risk) · W2 an `open_question` fact without topic triggers (reachable only through open questions; a direct question gets a `not_in_case` deflection) · W3 `allowedTags` outside `EMOTION_TAGS` · W4 a non-teaching fact needing a question without topic trigger (D-CM18; reachable only via the brain) · W5 an untruth without any resolving trigger (can never be corrected) · W6 an untruth resolved only by `rapport>=x` triggers (they only gate, D-CM19). Stage 1 implements rules 1–6 and 8 and W1–W6 (`validateCase`, tested); W1 also scans `innerMonologue`.

**Release rules (normative; implemented by `DisclosurePolicy`, T-CM2).** Per student turn *t*, after applying persona `factOverrides` (each override field replaces the base field):

- *Topics* of a fact = the topics in its `specific_question:x` / `follow_up:x` triggers. ICE item: topics in `unlock` ∪ its type topic (`idea → ideas`, `concern → concerns`, `expectation → expectations`).
- *Addressed* in turn *t*: the analysis topics intersect the fact's topics, or a non-topic trigger of the fact fires (`open_question`, `empathy_statement`, `summary`, `closing`, `asks_medication_list`, `points_out_discrepancy` as student acts; `exam:X` later).
- `rapport>=x` never fires alone; it gates an addressed fact (released only if rapport ≥ x). `follow_up:x` fires when topic x is addressed in a turn after the fact's current stage was *heard*.
- `spontaneous` → released on turn 0 (opener) or turn 1 if not yet heard, or when addressed.
- `open_question` → on an `open_question` act (max 2 per turn, by relevance `key > risk_factor > background > red_herring`) or when addressed.
- `specific_question` → only when addressed.
- `vague_then_full` → first addressed: `vague` (stage vague); addressed again on a later turn: `lay` (stage full).
- `rapport` → addressed **and** rapport ≥ threshold (its `rapport>=x` trigger, default 0.6); otherwise `Deflection{reason: "rapport_too_low"}` (only if no other fact of that topic is released this turn).
- Topic asked that no fact or ICE item of the persona has → `Deflection{reason: "not_in_case"}` (closed world: lay negative). `pertinentNegatives` are always available to the Speaker.
- Untruths: `lie` / `honest_error` → first addressed: stage `untruth` with `stated`; when any `caughtWhen` / `clarifiedWhen` trigger fires on a later turn → stage `corrected` with `lay` (+ cue `onCaught`). `contradiction` → `statements[0]`, next address `statements[1]` …; `resolvedWhen` is checked only after all statements were heard → `corrected` with `lay`. An untruth addressed again without a resolve trigger is not re-released (the Speaker repeats it).
- Max releases per turn `min(3, maxSentences)`; held facts stay releasable. ICE: same rules with `unlock` as triggers, max 1 ICE item per open question. Turn 0: max 1 spontaneous fact + 1 spontaneous ICE item.
- `endTriggers`: when `if` fires → `TurnPlan.end = {exitLine}`. All personas use `if: "closing"` (student says goodbye / "that's all"); `summary` stays a normal act (a recap mid-interview must not end the encounter).
- A release counts as *revealed* only when the sentence carrying its `{F-id}` marker was fully heard (`PatientEngine.commit`, §5); unheard releases stay releasable.

**Breaking changes from 0.1:** snake_case → camelCase · `id` → `caseId` · `door_note` → `medical.scenario.doorNote` · `patient` + `persona` → `personas[]` (`person`, `personality`) · `opening_line` → `persona.opener` · `facts[].importance` → `relevance` · `facts[].trigger` (free text) → `triggers` (typed) · `unknown_policy` → Speaker prompt template · `learning_objectives` → `medical.scenario.learningObjectives`. Kept: `review`, `truth`, `lay`, `vague`, `reveal` values, `keywords`, `pertinentNegatives`.

**Changelog:** 0.1 — first draft. 0.2 — medical/persona split, levels, typed triggers, scripted untruths, ICE, exam, diagnostics, SpeakerContext, validation rules (CM, T-S3). 0.2.1 (non-breaking) — types moved to `packages/shared/src/case.ts`; release rules; validation rule 8 + lint warnings; `SpeakerContext` moved to `runtime.ts` v0.3; fixed links (CM, T-CM1). 0.2.2 (additive) — `Trigger` gains `"closing"`; all 6 personas' `endTriggers` changed from `summary` to `closing` (case data, CM, plan revision 2026-11-28). 0.2.3 (additive, D-CM19) — `MvpFact.reveal` optional for non-teaching facts; release clarifications (spontaneous teaching points volunteerable on turns 0–1, ICE teaching points, `rapport>=x` always a gate incl. in `caughtWhen`, non-topic acts need a recent topic, `key` = must-elicit); ICE ids unique per persona; `persona.never` deprecated; case data fixes (leaks in `biography` / `mood`, relevance, duplicate pertinent negatives) (CM, 2026-11-28). 0.2.4 (additive) — `MvpPersona.innerMonologue?` and `MvpBehaviourRules.examplePhrases?` added to the MVP level (were Level-2 only; already in the case data, needed by `SpeakerContext` anchors, RM #29); Zod schema `packages/engine/src/cases/schema.ts` + `validateCase` (rules 1–6, 8, warnings W1–W6; unknown keys are kept) validate on load (CM, T-CM2 S1.1a).

---


## §2 LiveKit room protocol

- **Version:** 0.3.4 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts) (section "LiveKit room protocol") · Implemented by T-CM4 (agent, sender; events built by the Encounter, §5) and T-CM5 (web, receiver). Golden example events: `FIXTURE_VOICE_TURN` in [`@vip/shared/testing`](../packages/shared/src/testing/fixtures.ts). Supersedes the v0.1 provider table.

- Voice = cascade on LiveKit Agents for Node (D-CM2): browser ⇄ WebRTC ⇄ LiveKit ⇄ agent worker. Text mode does not use LiveKit (§4).
- Dispatch: the worker registers as `AGENT_NAME = "vip-patient"` (explicit dispatch). The server puts `roomConfig.agents = [{agentName, metadata: JSON DispatchMetadata {sessionId, caseId, personaId, debug}}]` into the participant token (§4).
- Text-stream topics (`TOPICS`):

| Topic | Direction | Payload | Notes |
|---|---|---|---|
| `lk.transcription` | agent → web (built in) | student + patient transcripts | patient text is clean (no markup) |
| `lk.chat` | web → agent (built in) | typed student text | handled as a normal user turn: LiveKit's default text-input callback calls `session.interrupt()` + `generateReply({userInput})`, which skips `onUserTurnCompleted` — so the agent calls the engine inside `llmNode` (one path for voice and text, T-CM4) |
| `vip.state` | agent → web | one JSON `VipStateEvent` per message | `session_started`, `patient_emotion`, `turn_debug`, `session_ended`, `error` |
| `vip.control` | web → agent | JSON `VipControlMessage` | `end_session`, `set_debug` |

- `patient_emotion` (label + intensity, no hidden data) is sent at the start of every reply. `turn_debug` (plan, releases with `because`, commit, rapport, affect, `TurnLatency`, snapshot) is sent **only** when `debug` is true and is rendered only behind the tutor toggle — never in student mode.
- `session_ended` carries `snapshot` (fact ids + stages) **only** when `debug` is true; in student mode it is `{type, reason}` only. `debug` defaults to false everywhere.
- **Embodiment input:** `patient_emotion {turn, emotion, intensity, at?}` is the only input any patient embodiment uses (Stage 1 SVG face; later a live avatar). `at` = sender time (epoch ms) of the reply start.
- **Reserved participant role — avatar (stage 2+):** an avatar worker (LiveKit `AvatarSession`) may join as its own participant with attribute `lk.publish_on_behalf` = agent identity (`PARTICIPANT_ROLES.avatarAttribute`); it consumes the agent's audio and publishes video + lip-synced audio. Therefore the agent sends patient audio only through `AgentSession`'s standard audio output (`session.output.audio`), and the web app renders the patient only through its `PatientView` component (video of the avatar participant if present, else the face).
- Patient audio carries emotion via per-reply TTS `instructions`; emotion tags (`[sighs]`) never reach TTS or `lk.transcription`.
- **Forward compatibility (0.3.1):** receivers parse `vip.state` / `vip.control` leniently — malformed JSON or an unknown `type` is ignored and logged, never an error. **Reserved** (not yet a union member): `vip.control {type: "exam", examId}` for K10 exam/results in voice mode; its result will be a new `vip.state` event.
- **Brain internals never reach the student (0.3.4, D-CM17, research 14 C7):** `BrainDecision.reason`, `release_blocked:*` events, `direction.note` and the `director` log summary appear only in tutor/debug output (`turn_debug`, logs), never in the student UI or in `vip.state` (`patient_emotion` etc.) while `debug` is false. Test: serialise everything sent to a student-mode client for a turn and grep for unreleased fact ids and `truth` (T-CM5 / T-CM6).
- **Debug is not a security boundary (0.3.1):** `DispatchMetadata.debug` and `set_debug` come from the client side. Env `ALLOW_DEBUG` (default false): the server puts `debug: false` into `DispatchMetadata` and the agent ignores `set_debug` when it is false. It keeps tutor data out of normal sessions; real tutor access would need authentication (out of scope). Gating happens in one place, the Encounter (§5).

**Changelog:** 0.1 — "Patient provider interface" table (start/sendText/interrupt; student_transcript, patient_text_delta, patient_turn_end, speech_started/stopped, error). 0.2 — replaced by the LiveKit room protocol in `protocol.ts` (built-in transcription/chat topics + `vip.state`/`vip.control`); breaking: no generic provider API, the text path moved to the HTTP API §4 (CM, T-CM1). 0.3 (breaking for readers, CM OK) — `session_ended.snapshot` is optional and only sent with debug on (fixes a fact-id leak in student mode); `debug` default false; `lk.chat` handling note; additive: `patient_emotion.at?`, reserved avatar participant role (`PARTICIPANT_ROLES`), embodiment rule (CM, plan revision 2026-11-28). 0.3.1 (additive, doc) — lenient parsers (unknown `type` ignored + logged); reserved `vip.control {type:"exam", examId}`; `ALLOW_DEBUG` + "debug is not a security boundary"; events emitted by the Encounter (CM, review fixes 2026-11-28). 0.3.2 (additive) — `VoicePipeline` (`cascade` | `realtime`), `DEFAULT_VOICE_PIPELINE`, optional `DispatchMetadata.pipeline` for the A/B of voice pipelines (D-CM14) (CM, 2026-11-28). 0.3.3 (additive) — per-hop latency tracking: `TurnLatency` += optional `endpointingMs`, `brainMs`, `guardMs`, `actorFirstTokenMs`, `firstSentenceMs`, `handoffMs`, `totalMs`, `marks` (`LatencyMarkName`, ms since t0); existing fields unchanged; who measures what: README §9 "Latency tracking" (CM, 2026-11-28). 0.3.4 (doc, D-CM17, research 14 C7) — brain internals stay off student channels (note above).

---

## §3 Turn log line

- **Version:** 0.2.7 (line format unchanged, `v: "0.2"`) · **Status:** DRAFT · **Owner:** CM (clemens) (lines built by `buildTurnLogLine` inside the Encounter, §5; file writer: `createTurnLogger` in `@vip/engine`)
- **Types (normative):** [`packages/shared/src/turnlog.ts`](../packages/shared/src/turnlog.ts) (`TurnLogLine`)
- One JSON object per committed patient turn, JSON Lines, one file per session: `logs/<YYYY-MM-DD>/<sessionId>.jsonl` (gitignored; `VIP_LOG_DIR` relative to the repo root). Written by the Encounter of whoever runs the engine (agent, server text mode, CLI, eval). Our eval data; also the input of a later debrief (K13), live via Encounter `turn_logged` events (server-side only).
- Fields: `v`, `ts`, `sessionId`, `caseId`, `personaId`, `mode` (`voice`/`text`/`cli`/`eval`), `engine` (impl + git SHA), `models`, `turn`, `student`, `patientRaw` (markup), `patientHeard`, `interrupted`, `topics`, `acts`, `analyzer`, `released` (with `because`), `revealed` (after commit), `iceRevealed`, `deflections`, `rapport`, `affect`, `ttsInstructions`, `latency` (`TurnLatency`), `tokens`, `events` (free-form strings; known: `analyzer_timeout`, `release_blocked:<factId>:<rule>`, actor-text monitor `out_of_role`, `diagnosis_term:<conditionId>`, `banned_term:<factId>`, `leak_suspect:<factId>` (also emitted by the engine commit rule: dedupe), see `turnlog.ts`).

**Breaking changes from 0.1:** `session` → `sessionId` · `case` → `caseId` + `personaId` · `provider` → `mode` + `engine` · `version` → `v: "0.2"` · `patient` → `patientRaw` + `patientHeard` · `revealed: ["smoking:vague"]` → `revealed: [{id, stage}]` plus `released: [{id, toStage, because}]` · `latency_ms` → `latency` object (`TurnLatency`, `firstAudioMs` = end of student speech → first patient audio) · `tokens {in, out}` → `{speakerIn, speakerOut, speakerCached?, analyzerIn?, analyzerOut?}` · added `ts`, `models`, `topics`, `acts`, `analyzer`, `iceRevealed`, `deflections`, `rapport`, `affect`, `ttsInstructions`, `interrupted`; camelCase keys.

**Changelog:** 0.1 — first draft. 0.2 — typed in `turnlog.ts`, fields above (CM, T-CM1). 0.2.1 (additive) — `TurnLogger {write, close}`, `CreateTurnLogger`, `BuildTurnLogLineArgs` / `BuildTurnLogLine` typed in `turnlog.ts` so agent, server and CLI code against them before `@vip/engine` exists (CM, plan revision 2026-11-28). 0.2.2 (doc) — lines are written by the Encounter (`buildTurnLogLine` owned by T-CM6 in `packages/engine/src/encounter/`); K13 debrief as a consumer (CM, review fixes 2026-11-28). 0.2.3 (additive) — `TurnLogLine.analyzer` += `llm_timeout`; optional `director {appraisal, challenge, reflection}`; new events `direction_dropped_leak`, `memory_dropped_leak`, `reflection_skipped`, `reflection_failed`; `v` stays `"0.2"` (D-CM15, CM). 0.2.4 (additive) — optional `director.source` (`llm` / `rules` / `fallback`); new events `brain_fallback`, `release_blocked:<factId>:<rule>`, `topic_dropped_no_evidence:<topic>`; the 0.2.3 reflection events are Stage 2; `v` stays `"0.2"` (D-CM16, CM). 0.2.5 (additive) — optional `TurnLogLine.pipeline` (`VoicePipeline`, voice only) + `BuildTurnLogLineArgs.pipeline?` as grouping key of `npm run latency`; `latency` carries the per-hop fields / `marks` of §2 0.3.3, `v` stays `"0.2"` (CM, 2026-11-28). 0.2.6 (additive) — optional `BuildTurnLogLineArgs.director` (copied into `TurnLogLine.director`, never as an `undefined` key); `events` now also come from `ReplyResult.events` (§5 0.1.11) (CM, T-CM12 #19, 2026-11-28). 0.2.7 (additive, comment/doc only) — event names of the actor-text monitor: `out_of_role`, `diagnosis_term:<conditionId>`, `banned_term:<factId>` (+ `leak_suspect:<factId>`, shared with the engine commit rule: dedupe at commit) (CM, T-CM22 #31, 2026-11-28).

---

## §4 HTTP API

- **Version:** 0.2.2 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts) (section "HTTP API") · Server: `apps/server` (Fastify) and client `apps/web` — both T-CM5 (D-CM10). Golden SSE sequences: `FIXTURE_TEXT_OPEN_TURN`, `FIXTURE_TEXT_STUDENT_TURN`, `FIXTURE_CASES` in [`@vip/shared/testing`](../packages/shared/src/testing/fixtures.ts).

| Method + path | Request | Response |
|---|---|---|
| `GET /api/health` | — | `HealthResponse {ok, engine, voice, debugAllowed?}` |
| `GET /api/cases` | — | `CaseSummary[]` (door note, setting, review, persona summaries; no hidden data; `PersonaSummary.style` is shown only in tutor mode) |
| `POST /api/sessions` | `CreateSessionRequest {caseId, personaId, mode, debug? (default false)}` | 201 `CreateSessionResponse`: voice `{sessionId, livekitUrl, token (TTL ≤ 15 min, with agent dispatch), roomName}` · text `{sessionId}` |
| `POST /api/sessions/:id/turns` | `TextTurnRequest` (`{kind:"open"}` first, then `{kind:"student", text}`) | `text/event-stream`, one JSON `TextTurnEvent` per `data:` line (`patient_delta`, `patient_done`, `state` wrapping a `VipStateEvent`, `error`) |
| `POST /api/sessions/:id/end` | — | `EndSessionResponse {snapshot?}` — snapshot only if the session has `debug: true` (text mode; voice ends via `vip.control`) |

Errors: non-2xx with `ApiError {error, details?}`. Secrets stay server-side; CORS only for the dev origin. Text mode runs the engine in-process, wrapped in an Encounter (§5), and commits each reply as fully heard (or the sent prefix if the client aborted).

- **`ALLOW_DEBUG`** (server env, default false): when false, `CreateSessionRequest.debug` is ignored (forced false, also in voice `DispatchMetadata`); `HealthResponse.debugAllowed` tells the web app to hide the toggle. **Debug is not a security boundary** — the flag comes from the client; real tutor access would need authentication (out of scope).
- **Forward compatibility:** the web app ignores (and logs) SSE events with an unknown `type`, including unknown `state` event types.

**Changelog:** 0.1 — first version (was "not defined yet", depended on OD-4 → D-CM1) (CM, T-CM1). 0.2 (breaking for readers, CM OK) — `EndSessionResponse.snapshot` optional, only with debug; `debug` default false; server owner T-CM4 → T-CM5 (CM, plan revision 2026-11-28). 0.2.1 (additive) — `HealthResponse` typed (+ `debugAllowed?`); `ALLOW_DEBUG`; `PersonaSummary.style` tutor-only display; lenient SSE parsing; "debug is not a security boundary" (CM, review fixes 2026-11-28). 0.2.2 (additive) — optional `CreateSessionRequest.pipeline` (voice only; copied into `DispatchMetadata`, D-CM14) (CM, 2026-11-28).

---

## §5 Patient runtime contract

- **Version:** 0.1.17 · **Status:** DRAFT · **Owner:** CM (clemens) (persona/affect/speaker parts with T-CM3; Encounter with T-CM6)
- **Types (normative):** [`packages/shared/src/runtime.ts`](../packages/shared/src/runtime.ts) · [`packages/shared/src/encounter.ts`](../packages/shared/src/encounter.ts) · Fake implementation for callers: [`fakeEngine.ts`](../packages/shared/src/testing/fakeEngine.ts) (`@vip/shared/testing`) · **Contract suite** both engines must pass: `runEngineContract(name, factory, opts?)` in [`contract.ts`](../packages/shared/src/testing/contract.ts) (`@vip/shared/testing/contract`, test files only). Framework-free (no LiveKit, no OpenAI types).

Per student turn (`PatientEngine.respond`):

```text
studentText → TurnAnalyzer.analyze (rules ≤ 30 ms; Stage 2 with director=hybrid: HybridAnalyzer = rules ∥ LLM, LLM result if within analyzerTimeoutMs (default 350), else rules)
            [Stage 1, director=llm (D-CM16): LlmDirector.decide = one brain LLM call (BrainInput → BrainDecision, within brainTimeoutMs, default 1500) → engine guard (hard case rules) → analysis + TurnPlan; timeout / invalid JSON → rule Director, event brain_fallback]
            → AffectModel.onStudentTurn (rapport + affect after appraisal and decay)
            → DisclosurePolicy.plan (pure; release rules §1) → TurnPlan
            → AffectModel.onReleases
            → SpeakerContext v0.3.1 (only released wording, history as heard, negatives, deflections, guarded direction/memory)
            → Speaker.stream (LLM, markup) → MarkupParser → PatientReply {plan, tts {voice, instructions, speed}, text (clean deltas), done}
playback    → PatientEngine.commit(replyId, SpokenReport {heardText, interrupted}) → CommitResult {revealed, iceRevealed, unheard}
            → (Stage 2, director=hybrid) Reflector.reflect(…) fire-and-forget; result applied at the next respond if ready, never awaited
```

- **Stage 1 Director = one brain + hard case rules (0.1.5, D-CM16, amends D-CM15):** two LLMs per turn, a brain (`LlmDirector`) and the actor. `LlmDirector.decide(BrainInput, signal) → BrainDecision` {`analysis` (`BrainTopic` = topic + `evidence` span, acts), `releases`, `iceReleases`, `deflections`, `lie?` (`LieAction` `state` / `maintain` / `correct`), `appraisal?`, `direction?`, `end?`, `reason`}. It is a proposal: the engine guard (T-CM2) reuses the rule policy's "is this release allowed now?" predicate (CONTRACTS §1 release rules: trigger fired from the guarded analysis, `rapport>=x` gate against engine-tracked rapport, legal stage steps, caps, `untruth` → `corrected` only when `caughtWhen` is satisfied, `not_in_case` → deflection); topics whose `evidence` is not in the utterance are dropped (union with `RuleAnalyzer` topics allowed); blocked proposals → events `release_blocked:<id>:<rule>`; `direction.note` leak-checked (`direction_dropped_leak`); appraisal clamped ±`APPRAISAL_MAX_DELTA`. Timeout (`brainTimeoutMs`, default `DEFAULT_BRAIN_TIMEOUT_MS` 1500, provisional) or invalid JSON → rule Director for the turn, event `brain_fallback`. `DirectorMode` += `"llm"`; `EngineConfig.brainModel?` / `brainTimeoutMs?`; `EngineDeps.brain?`; `LoadEngineConfig` reads `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS`; type default of `director` stays `rules`. The two items below (hybrid, Reflector) are **Stage 2**.
- **Hybrid Director (0.1.4, D-CM15; Stage 2 since D-CM16):** the LLM understands and proposes, deterministic rules decide what may be revealed. `TurnAnalysis` gains optional `appraisal`, `challenge`, `source` `llm` / `llm_timeout`; `Reflector` (slow brain) returns a `Reflection` {moodTarget, stageDirection, lieStance, memory}. Engine guards: `stageDirection.refs` only to released facts/ICE; `note` / `memory` dropped if they match an unreleased fact (`direction_dropped_leak`, `memory_dropped_leak`); `lieStance` only for facts with an `untruth`, `admit` never releases on its own (it lets the policy accept the student's `challenge` as `caughtWhen`); appraisal / moodTarget clamped ±`APPRAISAL_MAX_DELTA` (0.2) per dimension per turn. `DisclosurePolicy` alone decides releases. `EngineConfig.director` (`rules` default | `hybrid`, env `DIRECTOR`), `reflectorModel`, `EngineDeps.reflector?`.
- **Single writer:** only the engine mutates `SessionState`; callers read `snapshot()`. Calls are sequential: `open → commit → respond → commit …`. If `respond()` is called before the previous reply was committed, the engine commits it as fully heard and logs `"autocommit"`.
- **Commit semantics:** a fact counts as revealed only if the sentence carrying its `{F-id}` marker was fully heard; on interruption the rest stays releasable. Stages: `hidden → (vague) → full` or `hidden → untruth → corrected`.
- **Speaker markup v0.1:** plain text + `[tag]` (from `EMOTION_TAGS` ∩ persona `allowedTags`) + `{F-id}` / `{I-id}` after the sentence that conveys the item (one fact per sentence). Markup is stripped before TTS and transcript; tags drive subtitles, face and logs. OpenAI gpt-4o-mini-tts has no inline audio tags — tone comes from `VoiceStyler` → TTS `instructions` per reply.
- **Persona:** `PersonaProfileFactory` derives baseline affect, style rules, `maxSentences`, `VoiceProfile` and `TurnTimingProfile` (mapped to LiveKit turn handling by the agent) from `behaviour` (+ OCEAN if present). Never from demographics.
- **Optional persona anchors (0.1.15, #29):** `SpeakerContext.examplePhrases?` comes from `persona.personality.rules.examplePhrases`; `innerMonologue?` comes from top-level `persona.innerMonologue`. They contain only non-medical style examples and a mood primer, never hidden facts or gated ICE. Both actor renderers append a short reminder after the turn instructions; the chat system prefix is unchanged, and absent anchors preserve the earlier output. The real engine's context builder and case validation must preserve/map these fields (T-CM2 #1); adding renderer support does not imply that integration is complete.
- **Factories:** callers depend only on `PatientEngineFactory.create({caseFile, personaId, llm, config, sessionId})` and `CaseRepository`.
- **Wiring (0.1.1):** `EngineDeps` (analyzer, policy, personaFactory, affectModel, voiceStyler, `speakers: {llm, template}`, markupParser, now) is typed in `runtime.ts`; `@vip/engine` exports `createEngineFactory: CreateEngineFactory` and `loadEngineConfig: LoadEngineConfig`. **Speaker selection, one rule:** `EngineConfig.speaker` (`"llm" | "template"`, default `DEFAULT_SPEAKER_MODE = "template"`); the factory picks `deps.speakers[mode]`; `loadEngineConfig` maps env `SPEAKER`. Callers never construct a Speaker.
- **Heard text is approximate in voice mode:** OpenAI TTS has no word alignment, so LiveKit estimates where playback was cut; "sentence fully heard" can be off by a few words.
- **Encounter (0.1.2, `encounter.ts`):** `createEncounter({engine, caseFile, logger, mode, debug, allowDebug, models})` (in `@vip/engine`, T-CM6) wraps one engine for one session and is the only caller of it in agent, server and CLI. It is the single place for `VipStateEvent` construction (`session_started`, `patient_emotion`, `turn_debug`, `session_ended`), the debug-gating / leak rule, latency bookkeeping and `TurnLogLine` writing. Transports call `open / turn / commit / control / end` and forward only `kind: "state"` events. **Pending-commit rule:** `turn()` while a reply is uncommitted waits ≤ 300 ms (`DEFAULT_PENDING_COMMIT_WAIT_MS`) for its commit, else commits it as interrupted with unknown heard text (`heardText: ""`), never as fully heard (typed `lk.chat` input interrupts the patient before LiveKit reports what was heard).
- **Process config (0.1.2):** `loadEngineConfig` returns `EngineEnvConfig` (speaker set, absolute `casesDir` / `logDir` resolved against the repo root found by `findRepoRoot`, `allowDebug`); callers load `.env` from the repo root. LLM clients are built only by `createLlmClient(config)` (no-op for `SPEAKER=template` without analyzer model).
- **TTS seam (0.1.2):** `PatientReply.tts {voice, instructions, speed}` is the OpenAI adapter's view; `VoiceProfile.ttsVoice` / case `ttsVoiceId` are provider-specific (a per-provider voice map later). Optional `PatientReply.segments` (`{text, tags}` per sentence, tags kept) is reserved for providers with inline tags (ElevenLabs, Cartesia); unset in Stage 1.

**Changelog:** 0.1 — first version: analyzer, session state, disclosure plan, persona/affect, Speaker + markup, LLM client, engine facade; `SpeakerContext` v0.3 (supersedes v0.2 in the case types); `AffectModel.onReleases` takes optional `iceReleases` (CM, T-CM1). 0.1.1 (additive) — `SpeakerMode`, `DEFAULT_SPEAKER_MODE`, optional `EngineConfig.speaker`, `EngineDeps`, `CreateEngineFactory`, `LoadEngineConfig`; `SpokenReport.heardText` approximation note; contract suite + fixtures in `@vip/shared/testing` (CM, plan revision 2026-11-28). 0.1.2 (additive) — `encounter.ts` (`Encounter`, `EncounterOptions`, `EncounterReply`, `EncounterEvent`, `CreateEncounter`, `DEFAULT_PENDING_COMMIT_WAIT_MS`); `PatientReply.segments?`; `EngineEnvConfig`, `FindRepoRoot`, `CreateLlmClient`; `LoadEngineConfig` returns `EngineEnvConfig` (superset of the old return type; new optional `opts`); `EngineConfig.historyTurns` default 8 → **40** (no implementation yet); provider notes on `tts` / `ttsVoice`; contract suite: end trigger (`closing` → `plan.end.exitLine`, `ended` after commit; summary does not end) and `not_in_case` (`travel`) tests; fake engine: `closing` end trigger, `not_in_case` hints, honours the abort signal (CM, review fixes 2026-11-28). 0.1.3 (additive) — pipeline A support (D-CM14): optional `EngineConfig.externalSpeaker`, `PatientReply.speakerPrompt` (with the marker-free commit rule: release revealed if the heard transcript matches it, or if not interrupted; unreleased matches logged as suspected leaks), optional `EngineDeps.renderSpeakerPrompt` (CM, 2026-11-28). 0.1.4 (additive) — hybrid two-speed Director (D-CM15): `TurnAnalysis.source` += `llm` / `llm_timeout`, optional `appraisal` (`Appraisal`) and `challenge` (`Challenge`), `APPRAISAL_MAX_DELTA`; `SpeakerContext` v0.3.1 optional `direction` (`StageIntent`) + `memory`; `Reflector`, `ReflectInput`, `Reflection`, `StageDirection`, `LieStance`, `STAGE_NOTE_MAX_CHARS`; `DirectorMode`, `DEFAULT_DIRECTOR_MODE`, optional `EngineConfig.director` / `reflectorModel` (`analyzerTimeoutMs` default 350 in hybrid); optional `EngineDeps.reflector`; `LoadEngineConfig` also reads `DIRECTOR`, `REFLECTOR_MODEL` (CM, 2026-11-28). 0.1.5 (additive) — Stage-1 brain (D-CM16): `DirectorMode` += `"llm"` (`hybrid` kept, Stage 2); `BrainInput`, `BrainDecision`, `BrainTopic`, `LieAction`, `LlmDirector`, `DEFAULT_BRAIN_TIMEOUT_MS`; optional `EngineConfig.brainModel` / `brainTimeoutMs`; optional `EngineDeps.brain`; the D-CM15 types (`HybridAnalyzer` source values, `Challenge`, `Reflector`, `Reflection`, `ReflectInput`, `SpeakerContext.memory`, `reflectorModel`, `analyzerTimeoutMs`) marked Stage 2 in their JSDoc, unchanged; `LoadEngineConfig` also reads `BRAIN_MODEL`, `BRAIN_TIMEOUT_MS` (CM, 2026-11-28). 0.1.6 (additive) — `ReplyResult.timings` += optional `brainMs`, `guardMs`, `marks` (ms since `respond()`: `brainEnd`, `guardEnd`, `actorRequest`, `actorFirstToken`, `replyEnd`); the Encounter shifts them onto t0 (per-hop latency tracking, README §9) (CM, 2026-11-28). 0.1.7 (additive, D-CM17) — `LlmRequest.reasoning?` / `serviceTier?` (research 15: send `reasoning: "none"` on hot-path calls); `StudentAct` += `meta_probe` (rule-detected, blocks releases that turn); `DEFAULT_BRAIN_TIMEOUT_MS` 1500 -> 1200; JSDoc notes: `ReflectInput` Stage-2 target shape, `STAGE_NOTE_MAX_CHARS` (CM, 2026-11-28). 0.1.8 (additive, D-CM18) — `AddressedBy`; `BrainDecision.releases` items += `addressedBy`, `evidence`; JSDoc: guard semantics (hard rules for teaching points only) (CM, 2026-11-28). 0.1.9 (additive, D-CM21) — `LlmMode` (`live` / `replay` / `fake`), `DEFAULT_LLM_MODE` (`replay`), optional `EngineConfig.llmMode`; `LoadEngineConfig` also reads `LLM_MODE`; `createLlmClient` picks the client by it (CM, 2026-11-28). 0.1.10 (additive) — optional `EncounterOptions.pipeline` (`VoicePipeline`), copied into every `TurnLogLine.pipeline` (T-CM6 S1.0b needs it; brief said "pipeline from EncounterOptions") (CM, T-CM6, 2026-11-28). 0.1.11 (additive) — `LlmRequest.meta` (`LlmRequestMeta`: `kind`, `personaId`, `ctx`, `stages`, `brain`), ignored by real clients, used by `ReplayLlmClient`, filled by `LlmSpeaker`, brain seam for T-CM11; optional `PersonaProfile.style`, optional `SpeakerContext.personaId` (engine fills it so the replay bank is found); version number taken at commit time (CM, T-CM3 #2, 2026-11-28). 0.1.12 (additive) — optional `ReplyResult.events` (engine-side turn-log events, merged by the Encounter after carried and before transport events) and `ReplyResult.director` (`TurnLogLine["director"]`), filled by T-CM2 engine / T-CM11 brain; the Encounter stays the only writer of `TurnLogLine` (CM, T-CM12 #19, 2026-11-28); also optional `CommitResult.events?: string[]` (commit-time engine events such as `missing_ref:F-x`, `unexpected_ref:F-x`, `unconfirmed_release:F-x`, `leak_suspect:F-x`; merged into the same turn's log line), proposed by MN on #19. 0.1.13 (additive) — `SpeakableFact.stage?` (`Exclude<FactStage, "hidden">`, the version `say` holds; engine fills it, T-CM2); `LlmSpeaker` copies it into `LlmRequest.meta.stages`, the replay client picks a bank phrase only for a known stage and otherwise says `say` (CM, T-CM3 #2 review, 2026-11-28). · 0.1.14 — additive: `EncounterReply.speakerPrompt?` (copied from `PatientReply.speakerPrompt`; external-speaker pipelines such as realtime, T-CM10 #14).

**0.1.15 (additive, RM, T-CM20 #29, 2026-11-28):** optional `SpeakerContext.examplePhrases?: string[]` and `innerMonologue?: string` for non-secret behavior anchors already present in the Level-2 case types. Both actor renderers append the reminder after turn instructions, with a stable chat system prefix and unchanged behavior for absent anchors. The engine context mapping remains T-CM2-owned; no case-schema version change.

**0.1.16 (additive, CM, T-CM22 #31, 2026-11-28):** `APPRAISAL_RAPPORT_MAX_DELTA` = 0.1 in `runtime.ts`: the brain's `appraisal` rapport delta is clamped tighter than the mood dimensions (`APPRAISAL_MAX_DELTA` 0.2); rule-detected rapport deltas unchanged. The actor-text monitor (`checkActorText`) is an engine-internal pure function, no contract type.

**0.1.17 (additive, CM's T-CM2 session, #1 / #31, 2026-11-28):** optional `SessionState.gateRapport?: Unit` (research 14 C3): moved only by rule-detected acts (never by the brain's appraisal); every `rapport>=x` gate (facts, ICE, `caughtWhen`) reads `min(rapport, gateRapport ?? rapport)` through the one predicate `isReleaseAllowed` (rule policy and brain guard). Unset = `rapport` (unchanged behaviour). The engine writes it each student turn (T-CM2).
