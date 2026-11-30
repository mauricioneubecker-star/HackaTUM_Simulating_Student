# VIP architecture (as built)

> **Canonical architecture page.** It covers the system on `main` at submission (hackaTUM 2026, Avelios challenge,
> 2026-11-29). Every claim points to code or to a decision (`D-…` in
> [`coordination/DECISIONS.md`](../coordination/DECISIONS.md)). Interfaces are in
> [`coordination/CONTRACTS.md`](../coordination/CONTRACTS.md) (§1 case schema, document version 0.4.0, while the `schemaVersion` field in case files stays `"0.2"`;
> §2 to §5 each with their own changelog) and, as normative TypeScript, in [`packages/shared/src/`](../packages/shared/src/).
> The original design ([`vip-design/architecture.md`](vip-design/architecture.md), K1 to K17) and the build plan
> ([`build/README.md`](build/README.md)) are kept as history. Where they differ from this page, this page describes the
> code. Future work is in [`FUTURE.md`](FUTURE.md).

**How to read this page.** `D-CM…`, `D-MN…`, `D-LM…`, `D-RM…` are dated entries in the team's decision log
[`coordination/DECISIONS.md`](../coordination/DECISIONS.md) (`D-` + the initials of the team member who recorded it + a running
number, for example D-CM105). `K1` to `K17` are the components of the original design
([`vip-design/architecture.md`](vip-design/architecture.md) §2); `H-1`, `H-10`, … are requirement ids from
[`vip-design/requirements.md`](vip-design/requirements.md); `#n` are GitHub issues. You can read every section without
following them: they are the evidence, not the explanation.

**In one page.**

- **What it does.** A student interviews a virtual patient by voice or text; the patient reveals facts only when asked
  the right way, has moods, can lie and be caught, and the session ends with an evidence-based score card.
- **Core idea: facts apart from voice.** An LLM *brain* proposes what the question addressed; deterministic *case
  rules* decide what may be revealed; the *actor* (Speaker) that phrases the answer never sees the case file (§3.2, §8).
- **One session layer, three transports.** The same `Encounter` serves the text chat (Fastify HTTP + SSE), the voice
  agent (LiveKit) and a CLI (§2).
- **Voice pipeline in one sentence.** Local VAD and turn detection, OpenAI STT, a junk filter, one engine call in
  `llmNode` (brain, guard, affect, Speaker), a thinking sound while it runs, then expressive OpenAI TTS (or the Anam
  avatar), with the heard text committed back so an interruption counts only what the student heard (§2.2, §3.3).
- **Around it.** Deterministic diagnostic orders with a licensed image bank (§4), a Case lab that gives a person a new
  disease or builds patients from a persona dataset with LLM binding + LLM audit + code lints and no LLM numbers (§5), a
  deterministic score card with turn + quote evidence and a free offline eval harness (§6), and one `VIP_MODE` switch
  (`free` / `voice` / `full`) with a "Type yes" gate for paid modes (§7).
- **Honest limits.** Cases are AI-reviewed, not clinician-reviewed; voice latency was p50 4.6 s before the latest cuts
  (target <= 2.0 to 2.5 s); speech goes to OpenAI outside the EU (§3.4, §8). What comes next: [`FUTURE.md`](FUTURE.md).

## 0. What VIP is

VIP ("Virtual Interview Patient"; the UI brand is **LSD, Learn Simulate Diagnose**, D-LM2) is a virtual patient for
practising history taking (*Anamnese*). A medical student **talks** to it in the browser. The patient has a medical
background and a personality, answers with an emotional voice (optionally as a live avatar), reveals facts only when
asked the right way, can lie and be caught, and the session ends with an evidence-based score card.

One design rule runs through everything: **facts are kept apart from voice.** A *Director* (an LLM brain checked by
deterministic case rules) decides *what* may be revealed. An *actor* (the Speaker) decides only *how* to say it, and it
never sees the case file.

## 1. Component map

npm-workspaces monorepo (Node >= 22, TypeScript, Zod 4).

| Path | Role | Key entry points |
|---|---|---|
| [`packages/shared`](../packages/shared/src/) (`@vip/shared`) | Contracts and shared runtime values: case schema types, room protocol, turn log, Encounter interface, score card types, pricing / usage, env loader, defaults | `case.ts`, `protocol.ts`, `turnlog.ts`, `encounter.ts`, `scorecard.ts`, `runtime.ts`, `loadEnv.ts`, `pricing.ts`, `usage.ts`, `testing/` (fake engine, fixtures, contract suite) |
| [`packages/engine`](../packages/engine/src/) (`@vip/engine`) | **The patient.** Case loading, Director (brain + guard + rules fallback), affect, Speaker, Encounter session layer, diagnostics, debrief / score card, eval harness, slow brain (off), scripted student, usage | `engine/engine.ts`, `encounter/createEncounter.ts`, `brain/`, `director/`, `affect/`, `speaker/`, `diagnostics/`, `debrief/`, `eval/`, `slowbrain/`, `persona/`, `cli/` |
| [`apps/server`](../apps/server/src/) | Fastify 5 HTTP + SSE: case list, sessions, text turns, orders, score card, voice tokens, image bank, Case lab routes | `routes.ts`, `textTurn.ts`, `sessions.ts`, `voiceToken.ts`, `scoreLog.ts`, `caseFactory.ts` |
| [`apps/agent`](../apps/agent/src/) | LiveKit Agents 1.11 worker `vip-patient`: VAD, turn detection, STT, the engine call, TTS, fillers, optional Anam avatar | `main.ts`, `pipelines/cascade/PatientAgent.ts`, `pipelines/realtime/`, `turnHandling.ts`, `avatar/anam.ts`, `providers/openai.ts` |
| [`apps/web`](../apps/web/src/) | React 19 + Vite 8 student UI, tutor view and case builder | `App.tsx`, `components/` (Picker, PersonBuilder, Encounter, PatientView, OrdersPanel, EndScreen, ScoreCardPanel, GuardsPanel, …), `voice/`, `face/` |
| [`spikes/case-factory`](../spikes/case-factory/) | Case generator (disease module + persona → case file, LLM binding + LLM audit + code lints), replay cache | `src/pipeline.ts`, `src/stages-real.ts`, `registry/diseases/*.module.json` |
| [`cases/`](../cases/) | 4 hand-written cases × 2 personas, generated cases, image bank, phrase bank, scripted student lines | `*.case.json`, `generated/`, `images/`, `phrases/`, `student-lines/`, `sources/` |
| [`scripts/`](../scripts/), [`start.sh`](../start.sh) | Session start (`VIP_MODE`), latency and usage tools, calibration, filler eval | `session.ts`, `latency-agg.py`, `persona-calibration.ts`, `filler-eval.ts` |

The server imports `spikes/case-factory/src` only behind `CASE_FACTORY=1` (D-MN5, D-CM54;
[`apps/server/src/main.ts`](../apps/server/src/main.ts)).

## 2. One session layer, three transports

`createEncounter` ([`packages/engine/src/encounter/createEncounter.ts`](../packages/engine/src/encounter/createEncounter.ts))
wraps one `PatientEngine` for one session. It is the single place for state events (`session_started`,
`patient_emotion`, `patient_body`, `turn_debug`, `diagnostic_result`, `session_ended`), the debug / leak gate, latency
bookkeeping, turn-log writing (`buildTurnLogLine.ts`), diagnostic orders and the **pending-commit rule** (a reply cut off
by an interruption is committed as interrupted, with what was heard, never as fully heard; `encounter.turn` waits up to
300 ms for a late commit). Three thin adapters call `open / turn / commit / control / order`:

- **Text:** server routes ([`apps/server/src/routes.ts`](../apps/server/src/routes.ts), [`textTurn.ts`](../apps/server/src/textTurn.ts)).
- **Voice:** the LiveKit agent ([`apps/agent/src/main.ts`](../apps/agent/src/main.ts), `pipelines/*`).
- **CLI:** `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer` ([`packages/engine/src/cli`](../packages/engine/src/cli/)).

```mermaid
flowchart LR
  subgraph Browser["apps/web (React)"]
    UI[Picker · Encounter · Tutor view · End screen]
  end
  subgraph Server["apps/server (Fastify)"]
    R[routes.ts<br/>text SSE · orders · score · images]
    VT[voiceToken.ts]
    CF[caseFactory.ts<br/>CASE_FACTORY=1]
  end
  subgraph Agent["apps/agent (LiveKit worker)"]
    PA[PatientAgent<br/>VAD · STT · llmNode · TTS · fillers]
    AV[Anam avatar<br/>AVATAR=anam]
  end
  LK[(LiveKit room)]
  subgraph Engine["packages/engine"]
    ENC[Encounter]
    ENG[PatientEngine<br/>Director · Affect · Speaker]
  end
  LOG[(logs/date/session.jsonl)]
  OAI[[OpenAI: brain · speaker · STT · TTS]]

  UI -- "HTTP / SSE (text mode)" --> R
  UI -- "POST /api/sessions (voice)" --> VT
  UI == "WebRTC audio · vip.state · vip.control · lk.chat" ==> LK
  LK == dispatch ==> PA
  R --> ENC
  PA --> ENC
  ENC --> ENG
  ENG --> OAI
  PA --> OAI
  PA --> AV
  AV == video ==> LK
  ENC --> LOG
  R -- "GET /score reads" --> LOG
  CF -. generated cases .-> R
```

### 2.1 Text turn

```text
web ── POST /api/sessions {mode:"text"} ──▶ server: createEngineFactory + createLlm per session → createEncounter
    ── POST /api/sessions/:id/turns {kind:"open"|"student"} ──▶ encounter.open / turn
    ◀── SSE: state(patient_emotion) · patient_delta* · patient_done · state(turn_debug)? · state(session_ended)?
        (server commits the full clean text, or the sent prefix if the client aborted)
    ── POST /api/sessions/:id/order {method} ──▶ encounter.order → diagnostic_result
    ── POST /api/sessions/:id/debug ──▶ tutor toggle mid-session (only with ALLOW_DEBUG)
    ── POST /api/sessions/:id/end ──▶ encounter.control(end_session)
    ── GET  /api/sessions/:id/score ──▶ score card built from the on-disk turn log (works after the session is gone)
    ── GET  /api/diagnostic-images/:id ──▶ allow-listed image-bank file (never in the web bundle)
```

Routes: [`apps/server/src/routes.ts:174-313`](../apps/server/src/routes.ts) (health, cases, sessions, turns, order,
debug, score, end) plus the image route (`DIAGNOSTIC_IMAGE_PATH`, [`packages/shared/src/protocol.ts:421-425`](../packages/shared/src/protocol.ts)).
Sessions live in memory with idle expiry ([`apps/server/src/sessions.ts`](../apps/server/src/sessions.ts)).

### 2.2 Voice turn (cascade pipeline, the demo pipeline)

```mermaid
sequenceDiagram
  participant S as Student (browser)
  participant LK as LiveKit room
  participant A as PatientAgent (apps/agent)
  participant E as Encounter + Engine
  participant O as OpenAI
  S->>LK: mic audio
  LK->>A: audio frames
  A->>A: Silero VAD + local text turn detector (endpointing floor / cap)
  A->>O: STT gpt-4o-transcribe
  O-->>A: final transcript
  A->>A: sttNode junk filter (echo, noise, subtitle outros)
  A->>A: onUserTurnCompleted: choose thinking sound (early mode)
  A->>E: llmNode → encounter.turn(text)  [the ONLY engine call site]
  E->>O: brain (structured JSON, early resolve)
  E->>E: guard · orders · affect · SpeakerContext
  E->>O: speaker (streamed text)
  E-->>A: clean text + per-reply TTS instructions
  A-->>S: vip.state patient_emotion (face / avatar cue)
  A->>O: TTS gpt-4o-mini-tts (instructions, voice anchor)
  A-->>LK: patient audio (or via Anam avatar video)
  LK-->>S: audio + lk.transcription subtitles
  A->>E: commit(heard text, interrupted?) → turn log line
```

Details, with code:

- **Dispatch.** `POST /api/sessions {mode:"voice"}` returns a LiveKit token whose room config dispatches the agent with
  `DispatchMetadata` ([`apps/server/src/voiceToken.ts`](../apps/server/src/voiceToken.ts)). The agent builds the engine
  and the Encounter in its entry ([`apps/agent/src/main.ts:62`](../apps/agent/src/main.ts) loads the case, Case-lab cases
  included, #168).
- **Room protocol.** State events go to the browser as text streams on topic `vip.state`; the browser sends
  `end_session`, `set_debug` and `order` on `vip.control` (`TOPICS`, [`packages/shared/src/protocol.ts:510-522`](../packages/shared/src/protocol.ts)).
  Subtitles are LiveKit `lk.transcription`; typed input arrives as `lk.chat` and lands in the same chat context as speech.
- **PatientAgent** ([`apps/agent/src/pipelines/cascade/PatientAgent.ts`](../apps/agent/src/pipelines/cascade/PatientAgent.ts))
  overrides (line numbers as of `main` e82a432) `onUserTurnCompleted` (:237, fillers), `sttNode` (:315, junk filter, [`sttJunkFilter.ts`](../apps/agent/src/sttJunkFilter.ts)),
  `llmNode` (:350, the only engine call, through `pickEngineCall`), and `ttsNode` (:452, per-reply instructions, filler
  lead-in). A placeholder LLM satisfies LiveKit; the engine produces the words. The engine is never called from
  `onUserTurnCompleted`, because LiveKit's default `lk.chat` callback never calls it (typed input would bypass the
  engine; [`build/README.md` §2](build/README.md)).
- **Turn handling** ([`apps/agent/src/turnHandling.ts`](../apps/agent/src/turnHandling.ts)): local Silero VAD, local
  `EnglishModel` text turn detector with per-persona endpointing, interruption mode `vad` with `minWords` 2.
- **Providers** ([`apps/agent/src/providers/openai.ts`](../apps/agent/src/providers/openai.ts)): STT `gpt-4o-transcribe`
  (optional noise reduction and prompt), TTS `gpt-4o-mini-tts` per reply with style instructions, wrapped in a stream
  adapter. The provider seam (`TTS_PROVIDER`, `STT_PROVIDER`) stays; ElevenLabs was dropped (D-MN3).
- **Offline-capable start**: the turn-detector model check and tokenizer cache probe
  ([`apps/agent/src/modelFiles.ts`](../apps/agent/src/modelFiles.ts), `npm run agent:models`, `npm run offline-check -w @vip/agent`).

**Realtime pipeline A** ([`apps/agent/src/pipelines/realtime/`](../apps/agent/src/pipelines/realtime/index.ts)): OpenAI
Realtime speaks only the engine's `speakerPrompt` (gated by the Director), and the heard transcript is committed back.
It is built but experimental: the A/B against cascade was not run, `VOICE_PIPELINE=cascade` is the default, and the
avatar needs cascade.

**Avatar** ([`apps/agent/src/avatar/anam.ts`](../apps/agent/src/avatar/anam.ts)): with `AVATAR=anam` (default `none`,
D-CM48) the agent starts the Anam plugin before the session; the Anam worker joins the room and publishes the patient's
video, and `FailoverAudioOutput` ([`failoverAudio.ts`](../apps/agent/src/avatar/failoverAudio.ts)) switches back to a
plain audio track if the avatar leaves. The web shows the video in `PatientView`, with the SVG face as fallback. The
avatar needs a public LiveKit URL (LiveKit Cloud, D-RM3); Anam's Free plan allows 3-minute sessions and 30 min/month.

## 3. The patient model (engine)

### 3.1 Case file

One case = one shared medical truth + 2 personas (`MvpCaseFile`, [`packages/shared/src/case.ts`](../packages/shared/src/case.ts),
validated with Zod on load by `FileCaseRepository`, [`packages/engine/src/cases/`](../packages/engine/src/cases/); rules
R1 to R13, warnings W1 to W7, CONTRACTS §1 document version 0.4.0; the `schemaVersion` field in case files stays
`"0.2"`, CONTRACTS §1 0.3.5 changelog). A case holds facts with reveal triggers and relevance (`key` facts are
teaching points), stages (hidden → vague → full; untruth stated → corrected), ICE items (ideas, concerns, expectations)
with rapport gates, lies (`untruth` with `caughtWhen`), pertinent negatives, optional pain points (`Fact.body`),
diagnostics with per-case indications, structured learning objectives, demographics and sources.

Hand-written cases on `main` ([`cases/`](../cases/)):

| Case | Personas | Notes |
|---|---|---|
| `angina-stable-001` | Frank Miller (`P-downplayer`), Linda Hoffmann (`P-worrier`) | the original demo pair |
| `pneumonia-cap-001` | Margaret Klein (`P-chatty`), Walter Klein (`P-withdrawn`) | |
| `t2dm-newonset-001` | Tom Berger (`P-impatient`), Sabine Wolf (`P-distrustful`) | |
| `migraine-noaura-001` | Nina Becker (`P-overthinker`), Lea Hartmann (`P-pragmatic`) | showcase case, [`build/demo-showcase.md`](build/demo-showcase.md); no test indications (D-CM85) |

All four carry `review: "reviewed"`, which means an **AI-agent review against cited guidelines, not a clinician review**
(D-CM67; the team has no member with a medical background). Generated cases carry `review: "unreviewed"`.

### 3.2 One turn through the engine

`PatientEngine.respond` ([`packages/engine/src/engine/engine.ts:281-338`](../packages/engine/src/engine/engine.ts)) runs
as a busy-guarded transaction (state is rolled back on any throw):

```mermaid
flowchart TD
  T[student text] --> AC[autocommit previous reply<br/>collect slow-brain plan if any]
  AC --> FL[TurnFlagger: keyword + fuzzy<br/>meta_probe / role_swap block releases]
  FL --> BR{DIRECTOR}
  BR -- llm --> B[Brain: one structured-output call<br/>gpt-5.4-mini, reasoning none, 2500 ms timeout,<br/>early resolve at the reason key]
  BR -- rules / fallback --> RA[RuleAnalyzer + RuleDisclosurePolicy]
  B --> G[Brain guard, two phases<br/>ids · stage steps · caps · gates · caughtWhen ·<br/>evidence substring · teaching points]
  B -- timeout / invalid JSON --> RA
  G --> P[TurnPlan: releases · ICE · deflections · orders · end]
  RA --> P
  P --> AF[Affect: clamped appraisal, persona baseline zone,<br/>expressCue → emotion label]
  AF --> SC[SpeakerContext<br/>released wording only]
  SC --> SP[Speaker: LLM or template<br/>spotlight · canary cut · actor monitor]
  SP --> R[PatientReply: clean text + TTS instructions]
  R --> CM[commit heard text → stages advance → turn log]
```

- **Director modes** (`DIRECTOR`, [`packages/engine/src/engine/config.ts:66`](../packages/engine/src/engine/config.ts)):
  `llm` is the default (`DEFAULT_DIRECTOR_MODE`, [`packages/shared/src/runtime.ts`](../packages/shared/src/runtime.ts));
  `rules` is the free path and the fallback. The schema still accepts `hybrid`, but nothing implements it: the engine
  branches only on `director === "llm"` ([`engine.ts:666`, `:812`](../packages/engine/src/engine/engine.ts)), so `hybrid`
  behaves like `rules`. The Reflector slot is commented out ([`engine/deps.ts:37`](../packages/engine/src/engine/deps.ts)).
- **Brain** ([`packages/engine/src/brain/`](../packages/engine/src/brain/)): sees the full case and state; returns
  analysis (topics with evidence spans, acts), releases with `addressedBy` + evidence, ICE releases, deflections,
  appraisal, direction, orders heard in speech, `end`, `reason`. It has **no `lie` field** (D-CM69): the lie stance comes
  from the engine's challenge rules ([`engine/lieStance.ts`](../packages/engine/src/engine/lieStance.ts)). Early resolve:
  [`brain/early.ts`](../packages/engine/src/brain/early.ts) (`BRAIN_EARLY_RESOLVE`, on by default).
- **Guard** ([`director/brainGuard.ts`](../packages/engine/src/director/brainGuard.ts),
  [`releaseAllowed.ts`](../packages/engine/src/director/releaseAllowed.ts)): checks structure only (D-CM30). Teaching
  points (`key` facts, untruths, `rapport>=x` gates) are hard-gated; a lie is corrected only when `caughtWhen` holds; a
  topic or release that rests only on an unexplained clinical abbreviation is dropped (D-CM81).
- **Disclosure rules in code.** Asked pertinent negatives get a direct qualified denial. Extra volunteering is limited to
  case-authored `volunteer: "unrelated"` facts, with one seeded 30% draw per eligible turn and at most one fact
  ([`director/volunteering.ts`](../packages/engine/src/director/volunteering.ts), D-RM5, #180). No symptom is ever
  invented. The talk ends only on the student's own closing phrase (D-MN7).
- **Affect** ([`packages/engine/src/affect/`](../packages/engine/src/affect/)): rapport plus five dimensions; brain
  appraisal applied clamped; rendered relative to the persona's fixed baseline (`zone.ts`, D-CM63); positive cues under
  baseline guardrails (`expression.ts`, D-CM64). Labels are `neutral` + Anam's 11 Director-Notes cues (D-RM2 / D-CM51),
  shared by the SVG face ([`apps/web/src/face/faceParams.ts`](../apps/web/src/face/faceParams.ts)), the voice styler
  (per-reply TTS instructions), the avatar and the logs.
- **Persona** ([`packages/engine/src/persona/`](../packages/engine/src/persona/)): style presets (baseline affect,
  timing, endpointing, voice), OCEAN traits and personality presets, example phrases and inner monologue.
- **Speaker** ([`packages/engine/src/speaker/`](../packages/engine/src/speaker/)): `SPEAKER=llm` (default,
  `gpt-5.4-mini`, markup parser) or `template` (free). It sees only `SpeakerContext` (released wording, persona, affect,
  direction, history, negatives, deflections, unclear terms, orders), never the case. Online guards: student text is
  spotlighted (`spotlight.ts`), a per-session canary cuts a recited prompt before TTS (`canary.ts`), and an actor-text
  monitor flags `out_of_role`, diagnosis terms, banned terms and leak suspects at about 0 ms (`actorMonitor.ts`).
- **LLM seam** ([`packages/engine/src/llm/`](../packages/engine/src/llm/)): `LLM_MODE=live|replay|fake`. `replay`
  answers from `cases/phrases/` and `cases/student-lines/`, so the whole stack runs free; tests pin it. Keep-alive and a
  zero-token warmup cut connection setup (`LLM_KEEPALIVE_MS`, `LLM_WARMUP`).
- **Slow brain** ([`packages/engine/src/slowbrain/`](../packages/engine/src/slowbrain/)): an optional off-hot-path plan
  (mood target, one speaker note, improvised memory) behind `SLOW_BRAIN=on`, **off by default** (D-CM57, D-CM61). It
  never touches lie stance, releases, gates or ICE. Experiment: [`build/slowbrain-experiment.md`](build/slowbrain-experiment.md).

### 3.3 Fillers (thinking sounds)

Right after the student finishes, the patient can make a short sound in its own voice ("Hm.", "Oh…") so the wait is not
dead air ([`apps/agent/src/pipelines/cascade/fillers.ts`](../apps/agent/src/pipelines/cascade/fillers.ts)). Since #213
(D-CM101) the choice is a rule, not a random gate ([`fillerChoice.ts`](../apps/agent/src/pipelines/cascade/fillerChoice.ts)):
social turns get none, a patient stirred relative to their own baseline (engine `readZone`) gets *emotional*, sensitive
topics get *hesitant*, open questions get *thinking*, yes/no questions get *quick*; a non-social turn whose end-of-turn
wait is at least `FILLER_SLOW_MS` (default 1500) gets one; at most 2 fillers in a row unless the patient is emotional. A hesitant sound on the lie topic is a per-case opt-in (`Lie.fillerTell`; on for Nina). Clips are
synthesised in parallel at session start with the same voice anchor as replies (75087a9), and the turn log records the
filler. Modes `REACTION_FILLERS=off|early|lead-in` (default `lead-in` with the avatar, else `early`, #202).
These rules are the D-CM105 fixes (b03b5f6) after an offline evaluation ([`build/filler-eval.md`](build/filler-eval.md))
found the old absolute mood rule firing on Nina from turn 1 and about 95% fire rate with the 1.0 s cap.

### 3.4 Latency

Measured per hop on 2026-11-28/29 turn logs, **before** tonight's end-of-turn cuts
([`build/latency-analysis.md`](build/latency-analysis.md), aggregated by `scripts/latency-agg.py`):

| Hop | p50 (ms) |
|---|---|
| Voice: end of speech to first audio | 4572 (p90 5779) |
| Endpointing (end-of-turn wait) | 1328 (p90 3000) |
| STT final | 1001 |
| Brain | 931 |
| Speaker first sentence | 654 |
| TTS first audio | 1054 |
| Text chat: request to first text delta | 1545 |

Endpointing was the biggest hop and the only one that is a setting. The demo settings in `.env.shared` since cut it:
`ENDPOINT_FLOOR_MS` 300 (code default, D-CM94), `MAX_ENDPOINTING_MS_CAP=1000` (D-CM95), `VAD_MIN_SILENCE_MS=300` and
`STT_VAD_SILENCE_MS=200` (D-CM98), accepting more mid-question cut-offs. No re-measurement after these cuts is committed
(unverified). Perceived-latency aids: typing / thinking state at once (T-CM109) and fillers. Avatar sessions are not
measured honestly yet (the Anam plugin stamps first audio when sent, not when played). Targets: p50 <= 2.0 s
(`DIRECTOR=rules`) / <= 2.5 s (`DIRECTOR=llm`), 1.3 s stretch (H-10, D-CM17), ~1 s aspiration (D-CM86).

**Speculative speaker (#218, D-CM113; off by default, `SPECULATIVE_SPEAKER=on`).** The brain and the speaker run in series
(brain ~0.9 s, then the speaker's first sentence ~0.65 s). With the switch on, as soon as the rule analysis is done the engine
starts the speaker on the **rule** Director's plan (`onRulePlan` hook in
[`director.ts`](../packages/engine/src/engine/director.ts)) and holds its output inside the engine
([`speculate.ts`](../packages/engine/src/engine/speculate.ts)). When the brain's guarded plan is final, the engine builds
the final speaker request as always and compares it with the speculated one (`Speaker.fingerprint`, the rendered request):
equal → the held reply is used (its first sentence is usually ready); different → it is dropped unread and the speaker is
called normally (a miss costs one extra speaker call). The held text never leaves the engine before that verdict, so a
fact the brain withholds cannot be spoken. Predicate: a `neutral` brain direction is ignored by default
(`SPECULATIVE_SPEAKER_STRICTNESS=strict` counts it); a per-session breaker stops speculating after 8 speculated turns with
fewer than 3 hits. Turn logs: `speculation` block, events `spec_kept` / `spec_mismatch` / `spec_off:low_hit_rate`, marks
`specRequest` / `specFirstToken` / `specFirstSentence`. Offline hit-rate estimate:
[`latency-analysis.md` §6](build/latency-analysis.md) (`scripts/spec-agreement.ts`); live numbers unverified.

## 4. Diagnostics: orders and image bank

The student can order tests from a menu or **by speech** ("let's do a chest X-ray"). Results are deterministic lookups
from the case file, never generated live (H-8, D-CM45, D-LM4 / D-CM53). Orders never change what the patient knows.

- Lookup and regions: [`packages/engine/src/diagnostics/lookup.ts`](../packages/engine/src/diagnostics/lookup.ts),
  [`regionAnswer.ts`](../packages/engine/src/diagnostics/regionAnswer.ts) (the patient asks back "an X-ray of what?").
- Speech orders: the brain extracts them ([`brain/orders.ts`](../packages/engine/src/brain/orders.ts)), checked against
  the utterance ([`orderGuard.ts`](../packages/engine/src/diagnostics/orderGuard.ts)), with a deterministic matcher as
  backup ([`orderMatcher.ts`](../packages/engine/src/diagnostics/orderMatcher.ts), D-LM6). `ORDER_SPEECH=off` turns it off.
- Image bank: real, licensed images (PD / CC0 / CC BY / CC BY-SA, <= 400 kB, AI review) in
  [`cases/images/`](../cases/images/) with `CREDITS.md`, served only through the allow-listed image route
  ([`imageBank.ts`](../packages/engine/src/diagnostics/imageBank.ts), D-LM5 to D-LM7).
- Web: `OrdersPanel` and a black-screen `TestTransition` around a result.
- The ECG is a placeholder (`PTB-XL:TBD`) in all cases and is never displayed.

## 5. Case generation (Case lab)

Full write-up: [`case-generation/README.md`](case-generation/README.md). Code: [`spikes/case-factory/`](../spikes/case-factory/),
served by [`apps/server/src/caseFactory.ts`](../apps/server/src/caseFactory.ts) (11 routes under `/api/case-factory/*`,
tutor-only, registered only with `CASE_FACTORY=1`).

- **Authored presets:** the four hand-written cases above.
- **Two generation paths, one pipeline:** `constraints → binding (LLM) → audit (separate LLM call, repair rounds) →
  B-lints → write`, with a committed sha256-keyed replay cache. Numbers (labs, vitals) come only from the disease module
  and assembly files, never from the LLM; the lie is decided by code from personality (D-CM55, lie-rule@2), behaviour by
  behaviour-map@2 (D-CM74).
  - *Dataset-row path*: disease module + one of 6 Nemotron-Personas-Germany rows + seed.
  - *Keep-person path* (D-CM93): an authored person keeps name, biography, personality and voice and gets another
    disease; only binding and audit are paid calls. Eligibility uses the module's **hard** age / sex band (D-CM102,
    43b3757): angina 18+, pneumonia 60+, migraine women 25-55 (50-55 warn), t2dm from 30
    ([`registry/diseases/*.module.json`](../spikes/case-factory/registry/diseases/)); keep-person audits use the
    age-scope rule `case-audit@5`.
- **Four disease modules:** angina-stable, pneumonia-cap, t2dm-newonset, migraine-noaura (each with assembly and
  assembly-v2).
- **Live vs replay** (D-CM97): cached combinations replay for free; uncached ones generate live with
  `CASE_FACTORY_LIVE=1` (on in `.env.shared`; `free` mode blanks it), about $0.012 to $0.03 per case on `gpt-5.4-mini`,
  capped by `CASE_FACTORY_MAX_USD` (0.25 in `.env.shared`) per process and `CASE_FACTORY_MAX_USD_TOTAL` (1.0) across
  processes. Since D-CM104 missing keep-person swaps generate live on first click.
- **UI:** the picker's per-person strip ([`PersonBuilder.tsx`](../apps/web/src/components/PersonBuilder.tsx), D-CM91):
  disease dropdown (eligible / not eligible with reason / not prepared / live, paid), "Adjust character" opens the
  personality designer; `?lab=1` keeps the older Case lab page. Generated cases are played through the `play` route
  and are not part of `GET /api/cases`.

Committed generated cases ([`cases/generated/`](../cases/generated/)): dataset rows angina r0 to r4, pneumonia r2/r3,
t2dm r0 to r3, and two keep-person swaps (Walter → angina, Frank → t2dm).

## 6. Evaluation

### 6.1 Score card (end screen)

`GET /api/sessions/:id/score` reads the session's turn log and order log lines from disk
([`apps/server/src/scoreLog.ts`](../apps/server/src/scoreLog.ts)) and calls `buildScoreCard`
([`packages/engine/src/debrief/score.ts`](../packages/engine/src/debrief/score.ts); types in
[`packages/shared/src/scorecard.ts`](../packages/shared/src/scorecard.ts)). Because it reads the log, it works for voice
sessions and after the session is removed; server and agent must share `VIP_LOG_DIR`.

- **Two separate scores, no combined grade** (D-MN4): medical history and communication. Every point carries evidence
  (turn + quote); deterministic, judged from the transcript words, not tone.
- ICE items count only when the student asked about that ICE topic (D-CM79); multi-part pertinent negatives count when
  any part is asked, by a code matcher with synonyms (D-CM80, [`negativeMatch.ts`](../packages/engine/src/debrief/negativeMatch.ts)).
- **Orders** ([`ordersScore.ts`](../packages/engine/src/debrief/ordersScore.ts)): +2 `must`, +1 `plausible`, -1 not
  indicated (repeat counts once, floor 0). **Efficiency**: items per turn, repeats and unnecessary tests, empty turns;
  shown as a neutral tile (D-CM104 F5).
- **Learning objectives** ([`objectives.ts`](../packages/engine/src/debrief/objectives.ts)): structured objectives group
  existing evidence and add no points (D-CM56); plain-string objectives are "not assessable".
- D-CM104 fixes on `main` (014421c, fc772d5): headline by key facts, a lie caught / not caught pill, objective misses
  capped at 2, readable negative labels, more red-flag synonyms.
- Older checklist debrief CLI: `buildDebrief`, `renderMarkdown` ([`debrief/index.ts`](../packages/engine/src/debrief/index.ts)).

### 6.2 Offline evaluation harness

All free (replay / template / rules), no paid call by default:

- Deterministic consistency checks, lie-collapse metric (D-CM76), invented-detail metric (report only, D-CM77), replay
  runner and report ([`packages/engine/src/eval/`](../packages/engine/src/eval/); [`build/text-eval.md`](build/text-eval.md)).
- Human-transcript benchmark (Fareez, PriMock57; [`eval/benchmark/`](../packages/engine/src/eval/benchmark/)).
- Demographic counterfactual swap runner ([`scenarios/swap*.ts`](../packages/engine/src/scenarios/), #90).
- Scripted students and calibration replays ([`scripts/persona-calibration.ts`](../scripts/persona-calibration.ts),
  [`calibration/README.md`](calibration/README.md); targets 8 to 12 turns for an empathic student, D-CM82).
- Committed run folders: [`build/benchmark-runs/`](build/benchmark-runs/README.md) (scenario runs, brain latency A/B,
  slow-brain pilot, Claude-as-student runs, lie check, swap, calibration).
- End-to-end coverage matrix: [`build/e2e-coverage.md`](build/e2e-coverage.md) (snapshot before the 2026-11-29 changes).

## 7. Config model and start paths

Full reference: [`../STARTUP.md`](../STARTUP.md); every setting is documented inline in [`../.env.shared`](../.env.shared).

- **Env layering** (D-CM96, #210): process env > local `.env` (secrets: `OPENAI_API_KEY`, LiveKit, Anam; `VIP_WHO`) >
  committed `.env.shared` (all non-secret settings). A local override of a shared key prints a warning naming the key
  ([`packages/shared/src/loadEnv.ts`](../packages/shared/src/loadEnv.ts)). The browser never sees any of these.
- **One variable, `VIP_MODE`** ([`scripts/session.ts:45-82`](../scripts/session.ts)):

  | Mode | Starts | Patient | Cost |
  |---|---|---|---|
  | `free` | server + web | text, rules brain, template speaker, replay LLM, SVG face; LiveKit and live case generation blanked | nothing |
  | `voice` | server + agent + web (+ local `livekit-server --dev` if `LIVEKIT_URL` is local) | voice, LLM brain + speaker, OpenAI STT / TTS, SVG face | OpenAI |
  | `full` | as voice; needs a public LiveKit URL | plus the Anam avatar | OpenAI + Anam minutes |

- **Paid confirmation** (D-CM100): `./start.sh` / `npm run session` take the mode from the argument, the shell, `.env`,
  then `.env.shared` (shared default `voice`); a paid mode asks "Type yes" on a terminal and refuses without one unless
  `--yes`. Legacy `npm run demo` has no mode and no prompt.
- **Tutor features**: the start scripts set `ALLOW_DEBUG=true` and `CASE_FACTORY=1` in every mode (D-MN8); `--student`
  (`VIP_STUDENT=1`) turns both off.
- **`./start.sh`** waits for `/api/health` and (voice / full) the agent's `registered worker`, then prints
  `VIP_READY http://localhost:5173`; a process-group watchdog stops everything within about 2 s if it dies.

## 8. Quality, safety and cost

- **Leak guard (closed world):** the Speaker never sees the case; TurnFlagger blocks meta-probe / role-swap turns
  ([`director/flags.ts`](../packages/engine/src/director/flags.ts), [`fuzzyFlags.ts`](../packages/engine/src/director/fuzzyFlags.ts));
  spotlighting, canary cut and actor monitor on the actor side; the brain's `reason` and blocked releases never reach the
  student.
- **Tutor / student separation:** the server forces debug off unless `ALLOW_DEBUG`; the student view never receives
  `turn_debug`, `case_debug` or scripts. `npm run leakcheck` builds the web bundle and checks it carries no case
  content ([`apps/web/scripts/leakcheck.ts`](../apps/web/scripts/leakcheck.ts)). Not a security boundary against a
  hostile operator.
- **Tests:** 231 test files with about 3,000 test cases (counted with grep over `*.test.ts(x)`, not a run).
  `npm run check` = typecheck + tests + web leakcheck. Default tests are pinned to `SPEAKER=template LLM_MODE=replay
  DIRECTOR=rules` and need no key ([`vitest.pin.ts`](../vitest.pin.ts)); live tests only behind `VIP_LIVE=1`.
- **Medical content:** AI-agent review against cited guidelines (D-CM67), stated as "AI-reviewed, not clinician-reviewed";
  generated cases are `unreviewed`. A training tool, not medical advice. Synthetic patients only.
- **Privacy:** speech and text go to OpenAI (outside the EU; accepted for the demo, D-CM7) and, in `full` mode, to Anam.
- **Cost control:** each paid run needs a human yes and a planned [`BUDGET.md`](../coordination/BUDGET.md) line, actuals
  after (`npm run usage -- --collect …`); per-session spend from the usage recorder
  ([`packages/shared/src/usage.ts`](../packages/shared/src/usage.ts), [`pricing.ts`](../packages/shared/src/pricing.ts),
  `logs/usage`); hard caps for live case generation.
- **Secrets:** only in the gitignored `.env`; the scripts never print key values.

## 9. Extension seams

| Seam | Where | Today |
|---|---|---|
| Director | `DIRECTOR`, `EngineDeps.brain` | `llm` (default), `rules`; `hybrid` accepted but unimplemented |
| Slow brain / Reflector | `SLOW_BRAIN`, `engine/deps.ts` | slow brain built, off; Reflector slot empty |
| LLM client | `LLM_MODE` | live, replay, fake |
| Speaker | `SPEAKER` | llm, template |
| Voice pipeline | `VOICE_PIPELINE` | cascade (demo), realtime (experimental) |
| STT / TTS provider | `STT_PROVIDER`, `TTS_PROVIDER`, `TtsAdapter` | OpenAI only |
| Avatar | `AVATAR`, `PatientView` | none (SVG face), anam |
| Turn flagger | `EngineDeps` flagger seam | keyword + fuzzy; a local classifier can plug in |
| Cases | `CaseRepository`, case factory | authored files, generated cases behind `CASE_FACTORY` |

## 10. Where to read more

| Topic | Document |
|---|---|
| Start a session, modes, config | [`STARTUP.md`](../STARTUP.md), [`.env.shared`](../.env.shared) |
| Demo script and failure modes | [`build/RUNBOOK.md`](build/RUNBOOK.md), [`build/demo-showcase.md`](build/demo-showcase.md) |
| Interfaces and versions | [`coordination/CONTRACTS.md`](../coordination/CONTRACTS.md) |
| Decisions | [`coordination/DECISIONS.md`](../coordination/DECISIONS.md), [`build/decision-register.md`](build/decision-register.md) |
| Original design and research | [`vip-design/architecture.md`](vip-design/architecture.md), [`vip-design/requirements.md`](vip-design/requirements.md), [`vip-design/research/`](vip-design/research/README.md) |
| Build plan and env reference (history + §6 variables) | [`build/README.md`](build/README.md) |
| Latency | [`build/latency-analysis.md`](build/latency-analysis.md), [`build/latency-baseline.md`](build/latency-baseline.md) |
| Case generation | [`case-generation/README.md`](case-generation/README.md), [`spikes/case-factory/README.md`](../spikes/case-factory/README.md) |
| Calibration | [`calibration/README.md`](calibration/README.md) |
| Roadmap | [`FUTURE.md`](FUTURE.md) |
