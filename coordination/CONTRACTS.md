# Contracts

Shared interfaces between components (`CLAUDE.md` §2.4). Every section has a **version**, a
**status** (`DRAFT` = proposal, `AGREED` = others may rely on it) and an **owner**.

All sections are owned by CM (clemens) for now (D-CM8). To change a section: edit it, bump the version, list
breaking changes under "Changelog", and post `→ CM` in `MESSAGES.md` (plus `→ all` if others must adapt).

Normative TypeScript for every section lives in [`packages/shared/src/`](../packages/shared/src/)
(`case.ts` §1 · `protocol.ts` §2 + §4 · `turnlog.ts` §3 · `runtime.ts` §5). Keep
`npx tsc --noEmit -p packages/shared` and `npm test` green when changing them.
Build plan using these contracts: [`docs/build/README.md`](../docs/build/README.md).

---

## §1 Case schema

- **Version:** 0.2.1 · **Status:** DRAFT · **Owner:** CM (clemens)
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

**Disclosure.** `reveal` uses the team vocabulary `spontaneous · open_question · specific_question · vague_then_full · rapport` (GMA speaking motivation 1 · 2 · 2 · 3 · 4). `triggers` refine it with typed expressions: `open_question`, `empathy_statement`, `summary`, `asks_medication_list`, `points_out_discrepancy`, `specific_question:<topic>`, `follow_up:<topic>`, `rapport>=<0..1>`, `exam:<X-id>`. Topics are a fixed list (`QuestionTopic` in the types).

**Untruths (scripted, intended).** `lie` {stated, caughtWhen, onCaught} · `honest_error` {stated, clarifiedWhen} · `contradiction` {statements, resolvedWhen}. Checker and debrief label them as intended, not as bugs.

**What the role-play model gets.** Never the case file. The engine builds a `SpeakerContext` per turn (persona, style rules, mood, affect, released facts as wording only, released ICE, negatives, deflections). Truth, diagnosis, differential and unreleased facts are not in that type, so they can't leak. Since 0.2.1 `SpeakerContext` lives in [`runtime.ts`](../packages/shared/src/runtime.ts) as v0.3 (§5); the v0.2 copy in the case types was removed.

**General rules live in the Speaker prompt template, not in each case:** lay language, short answers, closed world for medical content ("Not that I've noticed"), may improvise only non-medical details and keep them consistent, never the clinician role, never say it's an AI, no dialect or accent markers.

**Validation rules (any implementation must enforce):**
1. IDs unique across conditions, facts, ice, exam; prefixes `D-`, `F-`, `I-`, `X-`, `P-`.
2. `fact.condition`, `exam.painFact` and `factOverrides` keys point to existing IDs.
3. Exactly one condition with role `presenting` or `symptom_only`.
4. `reveal = "vague_then_full"` requires `vague`.
5. Each persona satisfies `medical.constraints` (sex, age range).
6. OCEAN T-scores 20–80; units 0–1.
7. Claude-drafted cases have `review: "unreviewed"`.
8. Every fact (after persona `factOverrides`) whose `reveal` is not `spontaneous` or `open_question` has at least one `specific_question:<t>` or `follow_up:<t>` trigger (otherwise it can never be released).

**Lint warnings (reported, not fatal):** W1 persona `rules` / `opener` / `mood` mention a keyword of a non-spontaneous fact (leak risk) · W2 an `open_question` fact without topic triggers (reachable only through open questions; a direct question gets a `not_in_case` deflection) · W3 `allowedTags` outside `EMOTION_TAGS`.

**Release rules (normative; implemented by `DisclosurePolicy`, T-CM2).** Per student turn *t*, after applying persona `factOverrides` (each override field replaces the base field):

- *Topics* of a fact = the topics in its `specific_question:x` / `follow_up:x` triggers. ICE item: topics in `unlock` ∪ its type topic (`idea → ideas`, `concern → concerns`, `expectation → expectations`).
- *Addressed* in turn *t*: the analysis topics intersect the fact's topics, or a non-topic trigger of the fact fires (`open_question`, `empathy_statement`, `summary`, `asks_medication_list`, `points_out_discrepancy` as student acts; `exam:X` later).
- `rapport>=x` never fires alone; it gates an addressed fact (released only if rapport ≥ x). `follow_up:x` fires when topic x is addressed in a turn after the fact's current stage was *heard*.
- `spontaneous` → released on turn 0 (opener) or turn 1 if not yet heard, or when addressed.
- `open_question` → on an `open_question` act (max 2 per turn, by relevance `key > risk_factor > background > red_herring`) or when addressed.
- `specific_question` → only when addressed.
- `vague_then_full` → first addressed: `vague` (stage vague); addressed again on a later turn: `lay` (stage full).
- `rapport` → addressed **and** rapport ≥ threshold (its `rapport>=x` trigger, default 0.6); otherwise `Deflection{reason: "rapport_too_low"}` (only if no other fact of that topic is released this turn).
- Topic asked that no fact or ICE item of the persona has → `Deflection{reason: "not_in_case"}` (closed world: lay negative). `pertinentNegatives` are always available to the Speaker.
- Untruths: `lie` / `honest_error` → first addressed: stage `untruth` with `stated`; when any `caughtWhen` / `clarifiedWhen` trigger fires on a later turn → stage `corrected` with `lay` (+ cue `onCaught`). `contradiction` → `statements[0]`, next address `statements[1]` …; `resolvedWhen` is checked only after all statements were heard → `corrected` with `lay`. An untruth addressed again without a resolve trigger is not re-released (the Speaker repeats it).
- Max releases per turn `min(3, maxSentences)`; held facts stay releasable. ICE: same rules with `unlock` as triggers, max 1 ICE item per open question. Turn 0: max 1 spontaneous fact + 1 spontaneous ICE item.
- `endTriggers`: when `if` fires → `TurnPlan.end = {exitLine}`.
- A release counts as *revealed* only when the sentence carrying its `{F-id}` marker was fully heard (`PatientEngine.commit`, §5); unheard releases stay releasable.

**Breaking changes from 0.1:** snake_case → camelCase · `id` → `caseId` · `door_note` → `medical.scenario.doorNote` · `patient` + `persona` → `personas[]` (`person`, `personality`) · `opening_line` → `persona.opener` · `facts[].importance` → `relevance` · `facts[].trigger` (free text) → `triggers` (typed) · `unknown_policy` → Speaker prompt template · `learning_objectives` → `medical.scenario.learningObjectives`. Kept: `review`, `truth`, `lay`, `vague`, `reveal` values, `keywords`, `pertinentNegatives`.

**Changelog:** 0.1 — first draft. 0.2 — medical/persona split, levels, typed triggers, scripted untruths, ICE, exam, diagnostics, SpeakerContext, validation rules (CM, T-S3). 0.2.1 (non-breaking) — types moved to `packages/shared/src/case.ts`; release rules; validation rule 8 + lint warnings; `SpeakerContext` moved to `runtime.ts` v0.3; fixed links (CM, T-CM1).

---


## §2 LiveKit room protocol

- **Version:** 0.2 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts) (section "LiveKit room protocol") · Implemented by T-CM4 (agent, sender) and T-CM5 (web, receiver). Supersedes the v0.1 provider table.

- Voice = cascade on LiveKit Agents for Node (D-CM2): browser ⇄ WebRTC ⇄ LiveKit ⇄ agent worker. Text mode does not use LiveKit (§4).
- Dispatch: the worker registers as `AGENT_NAME = "vip-patient"` (explicit dispatch). The server puts `roomConfig.agents = [{agentName, metadata: JSON DispatchMetadata {sessionId, caseId, personaId, debug}}]` into the participant token (§4).
- Text-stream topics (`TOPICS`):

| Topic | Direction | Payload | Notes |
|---|---|---|---|
| `lk.transcription` | agent → web (built in) | student + patient transcripts | patient text is clean (no markup) |
| `lk.chat` | web → agent (built in) | typed student text | handled as a normal user turn |
| `vip.state` | agent → web | one JSON `VipStateEvent` per message | `session_started`, `patient_emotion`, `turn_debug`, `session_ended`, `error` |
| `vip.control` | web → agent | JSON `VipControlMessage` | `end_session`, `set_debug` |

- `patient_emotion` (label + intensity, no hidden data) is sent at the start of every reply. `turn_debug` (plan, releases with `because`, commit, rapport, affect, `TurnLatency`, snapshot) is sent **only** when `debug` is true and is rendered only behind the tutor toggle — never in student mode.
- Patient audio carries emotion via per-reply TTS `instructions`; emotion tags (`[sighs]`) never reach TTS or `lk.transcription`.

**Changelog:** 0.1 — "Patient provider interface" table (start/sendText/interrupt; student_transcript, patient_text_delta, patient_turn_end, speech_started/stopped, error). 0.2 — replaced by the LiveKit room protocol in `protocol.ts` (built-in transcription/chat topics + `vip.state`/`vip.control`); breaking: no generic provider API, the text path moved to the HTTP API §4 (CM, T-CM1).

---

## §3 Turn log line

- **Version:** 0.2 · **Status:** DRAFT · **Owner:** CM (clemens) (writer: `createTurnLogger` in `@vip/engine`)
- **Types (normative):** [`packages/shared/src/turnlog.ts`](../packages/shared/src/turnlog.ts) (`TurnLogLine`)
- One JSON object per committed patient turn, JSON Lines, one file per session: `logs/<YYYY-MM-DD>/<sessionId>.jsonl` (gitignored). Written by whoever runs the engine (agent, server text mode, CLI, eval). Our eval data.
- Fields: `v`, `ts`, `sessionId`, `caseId`, `personaId`, `mode` (`voice`/`text`/`cli`/`eval`), `engine` (impl + git SHA), `models`, `turn`, `student`, `patientRaw` (markup), `patientHeard`, `interrupted`, `topics`, `acts`, `analyzer`, `released` (with `because`), `revealed` (after commit), `iceRevealed`, `deflections`, `rapport`, `affect`, `ttsInstructions`, `latency` (`TurnLatency`), `tokens`, `events`.

**Breaking changes from 0.1:** `session` → `sessionId` · `case` → `caseId` + `personaId` · `provider` → `mode` + `engine` · `version` → `v: "0.2"` · `patient` → `patientRaw` + `patientHeard` · `revealed: ["smoking:vague"]` → `revealed: [{id, stage}]` plus `released: [{id, toStage, because}]` · `latency_ms` → `latency` object (`TurnLatency`, `firstAudioMs` = end of student speech → first patient audio) · `tokens {in, out}` → `{speakerIn, speakerOut, speakerCached?, analyzerIn?, analyzerOut?}` · added `ts`, `models`, `topics`, `acts`, `analyzer`, `iceRevealed`, `deflections`, `rapport`, `affect`, `ttsInstructions`, `interrupted`; camelCase keys.

**Changelog:** 0.1 — first draft. 0.2 — typed in `turnlog.ts`, fields above (CM, T-CM1).

---

## §4 HTTP API

- **Version:** 0.1 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts) (section "HTTP API") · Server: `apps/server` (Fastify, T-CM4) · Client: `apps/web` (T-CM5).

| Method + path | Request | Response |
|---|---|---|
| `GET /api/health` | — | `{ok, engine, voice}` |
| `GET /api/cases` | — | `CaseSummary[]` (door note, setting, review, persona summaries; no hidden data) |
| `POST /api/sessions` | `CreateSessionRequest {caseId, personaId, mode, debug?}` | 201 `CreateSessionResponse`: voice `{sessionId, livekitUrl, token (TTL ≤ 15 min, with agent dispatch), roomName}` · text `{sessionId}` |
| `POST /api/sessions/:id/turns` | `TextTurnRequest` (`{kind:"open"}` first, then `{kind:"student", text}`) | `text/event-stream`, one JSON `TextTurnEvent` per `data:` line (`patient_delta`, `patient_done`, `state` wrapping a `VipStateEvent`, `error`) |
| `POST /api/sessions/:id/end` | — | `EndSessionResponse {snapshot}` (text mode; voice ends via `vip.control`) |

Errors: non-2xx with `ApiError {error, details?}`. Secrets stay server-side; CORS only for the dev origin. Text mode runs the engine in-process and commits each reply as fully heard (or the sent prefix if the client aborted).

**Changelog:** 0.1 — first version (was "not defined yet", depended on OD-4 → D-CM1) (CM, T-CM1).

---

## §5 Patient runtime contract

- **Version:** 0.1 · **Status:** DRAFT · **Owner:** CM (clemens) (persona/affect/speaker parts with T-CM3)
- **Types (normative):** [`packages/shared/src/runtime.ts`](../packages/shared/src/runtime.ts) · Fake implementation for callers: [`packages/shared/src/testing/fakeEngine.ts`](../packages/shared/src/testing/fakeEngine.ts) (`@vip/shared/testing`). Framework-free (no LiveKit, no OpenAI types).

Per student turn (`PatientEngine.respond`):

```text
studentText → TurnAnalyzer.analyze (rules ≤ 30 ms; optional LLM with analyzerTimeoutMs, default 250, falls back to rules)
            → AffectModel.onStudentTurn (rapport + affect after appraisal and decay)
            → DisclosurePolicy.plan (pure; release rules §1) → TurnPlan
            → AffectModel.onReleases
            → SpeakerContext v0.3 (only released wording, history as heard, negatives, deflections)
            → Speaker.stream (LLM, markup) → MarkupParser → PatientReply {plan, tts {voice, instructions, speed}, text (clean deltas), done}
playback    → PatientEngine.commit(replyId, SpokenReport {heardText, interrupted}) → CommitResult {revealed, iceRevealed, unheard}
```

- **Single writer:** only the engine mutates `SessionState`; callers read `snapshot()`. Calls are sequential: `open → commit → respond → commit …`. If `respond()` is called before the previous reply was committed, the engine commits it as fully heard and logs `"autocommit"`.
- **Commit semantics:** a fact counts as revealed only if the sentence carrying its `{F-id}` marker was fully heard; on interruption the rest stays releasable. Stages: `hidden → (vague) → full` or `hidden → untruth → corrected`.
- **Speaker markup v0.1:** plain text + `[tag]` (from `EMOTION_TAGS` ∩ persona `allowedTags`) + `{F-id}` / `{I-id}` after the sentence that conveys the item (one fact per sentence). Markup is stripped before TTS and transcript; tags drive subtitles, face and logs. OpenAI gpt-4o-mini-tts has no inline audio tags — tone comes from `VoiceStyler` → TTS `instructions` per reply.
- **Persona:** `PersonaProfileFactory` derives baseline affect, style rules, `maxSentences`, `VoiceProfile` and `TurnTimingProfile` (mapped to LiveKit turn handling by the agent) from `behaviour` (+ OCEAN if present). Never from demographics.
- **Factories:** callers depend only on `PatientEngineFactory.create({caseFile, personaId, llm, config, sessionId})` and `CaseRepository`.

**Changelog:** 0.1 — first version: analyzer, session state, disclosure plan, persona/affect, Speaker + markup, LLM client, engine facade; `SpeakerContext` v0.3 (supersedes v0.2 in the case types); `AffectModel.onReleases` takes optional `iceReleases` (CM, T-CM1).
