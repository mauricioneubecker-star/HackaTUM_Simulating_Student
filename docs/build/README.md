# VIP prototype — build plan (conversational layer)

> Plan from T-CM1 (clemens, 2026-11-28), revised after a cold review (D-CM9, D-CM10). Status: DRAFT.
> Contracts: [`coordination/CONTRACTS.md`](../../coordination/CONTRACTS.md) §1–§5 · normative types: [`packages/shared/src/`](../../packages/shared/src/).
> Task briefs: [T-CM2 engine core](T-CM2-engine-core.md) · [T-CM3 persona, emotion & Speaker](T-CM3-persona-emotion-speaker.md) · [T-CM4 voice agent](T-CM4-voice-backend.md) · [T-CM5 server + web](T-CM5-frontend.md) · [T-CM6 demo runbook + integration](T-CM6-demo-integration.md) · Stage 2: [T-CM7 consistency check v1](T-CM7-consistency-check.md) · [T-CM8 conversation benchmark](T-CM8-conversation-benchmark.md).

## 1. Goal and scope

**Goal now: the first functional prototype** of the conversational layer. A student **talks** to a
virtual patient in the browser and hears it answer with a voice that carries emotion; two personas of
the same case feel clearly different. End to end: voice in → patient engine → emotional voice out,
plus a text fallback that runs without LiveKit.

Every brief splits its work into **Stage 1 (first functional prototype)** — checkpoints, each ≤ 1 h with its
own ✔ — and **Stage 2 (after the demo works)** — a list nobody starts before M4 is green.

| Stage 1 (Sunday demo) | Stage 2 (only after M4) | Out of scope |
|---|---|---|
| Engine: Zod case load (rules 1–4, 8), rule analyzer (lexicon + case keywords + follow-up cue + fuse.js), release policy (spontaneous, open, specific, vague_then_full, rapport gate, lie — `honest_error` handled like a lie, not_in_case, caps, end), respond/commit, TemplateSpeaker, CLI | LlmAnalyzer, compromise lemmatisation, lint W1–W3, OCEAN / Level-2 fields, `contradiction` kind, scenario runner, property tests | Case creator, generated cases |
| Persona: style presets (baseline, maxSentences, voice, speed, timing), simple affect model (decay + ~5 signals + labels), VoiceStyler, LlmSpeaker prompt, markup parser (split-delta tests), OpenAI LlmClient, one paid model latency probe (human yes) | per-sentence tags/styling, `guarded` / `relieved` labels | Lip-sync, 3D avatar, voice cloning |
| Agent: fake engine first, then real; per-reply TTS instructions; persona timing; `patient_emotion` + `session_ended`; firstAudioMs logged; `lk.chat` handled | exact interruption commit, p50/p95 report, git SHA in logs | Exam, labs, ECG, imaging |
| Server (T-CM5): health, cases, voice token, text SSE, end | reconnect | Login, persistence, deployment |
| Web: picker, voice mode, subtitles, simple SVG face, text fallback, End button, raw-JSON debug toggle | full tutor panel (sparklines, chips), end-screen stages, Safari | Evaluation, scoring, debrief |
| Demo (T-CM6): runbook, install + one-laptop start, backup video | **T-CM7 consistency check v1** (deterministic checks on turn logs + replays, LLM judge behind `VIP_LIVE`); **T-CM8 conversation benchmark** (PriMock57 / Fareez human SP transcripts vs. VIP, same metrics, pitch chart) | |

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
                                                                              llmNode: first call → engine.open() ───▶ PatientReply (turn 0)
mic audio ═════════════════════════════════════════▶ room ═════════════════▶ VAD + turn detector → STT (gpt-4o-transcribe)
  ◀── lk.transcription (student) ─────────────────────────────────────────── user_input_transcribed
typed text ── lk.chat ─────────────────────────────────────────────────────▶ (default text callback: interrupt + generateReply({userInput}))
                                                                              ─ both paths: user message lands in chatCtx ─
                                                                              llmNode(chatCtx): last user message (not yet handled)
                                                                                engine.respond(text) ────────────────▶ TurnAnalyzer.analyze      (rules, ≤30 ms)
                                                                                                                        AffectModel.onStudentTurn
                                                                                                                        DisclosurePolicy.plan → TurnPlan
                                                                                                                        AffectModel.onReleases
                                                                                                                        SpeakerContext → Speaker.stream
                                                                                ◀──────────────────────────────────── PatientReply {plan, tts, text}
  ◀── vip.state patient_emotion ──────────────────────────────────────────── (from reply.plan.affect, before the first delta)
                                                                              llmNode  → ReadableStream<string> = reply.text (clean, markup stripped)
                                                                              ttsNode  → OpenAI TTS {voice, speed, instructions = reply.tts}
  ◀══ patient audio track ═══════════════════════════════════════════════════
  ◀── lk.transcription (patient, clean text) ───────────────────────────────
                                                                              conversation_item_added {text, interrupted}
                                                                                engine.commit(replyId, SpokenReport) ─▶ CommitResult (fact stages advance)
                                                                                TurnLogLine → logs/<date>/<sessionId>.jsonl
  ◀── vip.state turn_debug (only if debug) ─────────────────────────────────
End button ── vip.control {end_session} ───────────────────────────────────▶ vip.state session_ended (snapshot only if debug)
```

The engine is called **only in `llmNode`**, never in `onUserTurnCompleted`: LiveKit 1.11's default `lk.chat`
callback (`room_io.js`, `DEFAULT_TEXT_INPUT_CALLBACK`) runs `interrupt()` + `generateReply({userInput})`, which
never calls `onUserTurnCompleted`, so typed input would bypass the engine.

Text mode (no LiveKit, no STT/TTS; engine runs in-process in the server):

```text
apps/web ── POST /api/sessions {mode:"text"} ──▶ apps/server → PatientEngineFactory.create
         ── POST /api/sessions/:id/turns {kind:"open"|"student"} ──▶ engine.open / respond
         ◀── SSE TextTurnEvent: state(patient_emotion) · patient_delta* · patient_done · state(turn_debug)? · [state(session_ended)]
             (server commits with heardText = full clean text, or the sent prefix if the client aborted)
         ── POST /api/sessions/:id/end ──▶ EndSessionResponse {snapshot?}   (snapshot only with debug)
```

CLI (no server, no LiveKit): `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer`.

## 3. Packages, owners, interfaces

| Path | Task | Implements | Consumes |
|---|---|---|---|
| `packages/shared` | CM (additive changes: any owner, D-CM9) | all contracts (types only), `EngineDeps`, `TurnLogger`; `@vip/shared/testing` (fake engine, fixtures), `@vip/shared/testing/contract` (contract suite) | — |
| `packages/engine/src/{cases,director,engine,log,cli}` + `src/index.ts` | **T-CM2** | `FileCaseRepository`, `RuleAnalyzer`, `RuleDisclosurePolicy`, `PatientEngine(Factory)`, `TemplateSpeaker`, turn logger, CLI | T-CM3 parts via `EngineDeps` |
| `packages/engine/src/{persona,affect,speaker,llm,scenarios}` + `packages/engine/scenarios/` | **T-CM3** | `PersonaProfileFactory`, `AffectModel`, `VoiceStyler`, `LlmSpeaker`, `MarkupParser`, `LlmClient` (OpenAI + fake), `personaDeps()` | `SpeakerContext` (built by T-CM2) |
| `apps/agent` | **T-CM4** | LiveKit worker, room protocol sender side (§2), token script for the slice | `PatientEngineFactory`, `CaseRepository`, `TurnLogger` |
| `apps/server`, `apps/web` | **T-CM5** | HTTP API (§4), room protocol receiver side (§2), UI | `@vip/engine` (server only), `protocol.ts` types (web only) |
| `scripts/`, root `package.json` scripts, `.env.example`, `docs/build/RUNBOOK.md` | **T-CM6** | install script, `npm run demo`, runbook, integration checks | everything |
| `packages/engine/src/eval/`, `packages/engine/{test/eval,evals}/` | **T-CM7** (Stage 2) | deterministic checks, replay runner, optional LLM judge, report | `TurnLogLine` (§3), markup (§5), `createEngineFactory` |
| `packages/engine/src/eval/benchmark/`, `packages/engine/test/eval/benchmark/`, `data/` (gitignored) | **T-CM8** (Stage 2) | dataset download + normalisers, shared metrics, benchmark report + chart | `TurnLogLine` (§3), T-CM7 metric helpers, T-CM2 analyzer rules |
| `cases/` | CM drafts; medical teammate reviews | case files v0.2 (`endTriggers: closing`) | — |

Engine test folders (no overlap): T-CM2 `packages/engine/test/{cases,director,engine,log}/`, T-CM3
`packages/engine/test/{persona,affect,speaker,llm,scenarios}/`, T-CM7 `packages/engine/test/eval/`, T-CM8 `packages/engine/test/eval/benchmark/`.

Shared touchpoints (announce in MESSAGES before editing):
`packages/engine/package.json` (both engine tasks; deps via the lockfile rule §8), `packages/engine/src/index.ts`
(T-CM2 owns; T-CM3 sends its exports), `packages/engine/src/engine/deps.ts` (T-CM2 owns; T-CM3 swaps the stubs
for `personaDeps()` in its checkpoint **S1.6 "Integration"**), `.env.example` (T-CM6 owns; others add their vars
and say so), root `package.json` scripts (T-CM6).

## 4. Dependencies between tasks — everyone can start now

```text
T-CM4 agent ── S1.1 thin voice slice (fake engine, token script, Playground) ──▶ S1.3 T-CM5 page joins ──▶ ENGINE=real
T-CM5 server+web ── text loop with ENGINE=fake (or fixtures) ──▶ voice page against T-CM4's agent ──▶ ENGINE=real
T-CM2 engine core ── S1.0 compiling skeleton (index.ts + deps.ts) ── TemplateSpeaker ──▶ createEngineFactory() ──┐
T-CM3 persona/affect/speaker ── own tests + inline fakes ──▶ personaDeps() into deps.ts ──────────────────────────┴─▶ SPEAKER=llm
T-CM6 demo ── install script + runbook now ──▶ npm run demo once server/agent/web start ──▶ M4/M5 checks, backup video
T-CM7 consistency check (Stage 2) ── after M4: turn logs + replays through createEngineFactory ──▶ pitch numbers
T-CM8 conversation benchmark (Stage 2) ── after M4: PriMock57/Fareez + VIP logs, T-CM7 helpers ──▶ "VIP vs. human SP" chart
```

| Task | Starts now with | Blocks on | Hands over |
|---|---|---|---|
| T-CM2 | case files, shared types, own stubs | nothing | skeleton first (S1.0), then `createEngineFactory`, `FileCaseRepository`, `createTurnLogger`, `buildTurnLogLine`, `toCaseSummary`, `loadEngineConfig`, `TemplateSpeaker` |
| T-CM3 | shared types, hand-built `SpeakerContext` fixtures, its own `FakeLlmClient` | nothing (integration needs T-CM2's engine) | `personaDeps()`, `createOpenAiLlmClient`, `FakeLlmClient` |
| T-CM4 | `fakeEngineFactory`, raw JSON case loading, local `livekit-server --dev` | nothing | running agent; `ENGINE=real` once T-CM2 works |
| T-CM5 | `fakeEngineFactory` in the server, fixtures in the web tests | T-CM4's agent for voice mode only | server + web app |
| T-CM6 | brew, `.env.example`, runbook | the others for integration checks | `npm run demo`, runbook, backup video |
| T-CM7 (Stage 2) | after M4 | stable `TurnLogLine` (§3) + markup (§5), T-CM2's engine | `npm run eval -w @vip/engine`, report + summary numbers |
| T-CM8 (Stage 2) | after M4 | stable `TurnLogLine` (§3), T-CM7's metric helpers (jargon list, sentence count) | `npm run benchmark -w @vip/engine`, report + pitch chart |

## 5. Milestones

Now Sat ~04:30. Feature freeze **Sun ~07:00**; submission Sun 10:00.

| M | What works | Who | Target |
|---|---|---|---|
| M0 | Revised plan read, tasks claimed, T-CM2 skeleton pushed | all | Sat ~05:30 |
| M1v | **Voice slice:** local LiveKit + token script + Playground/minimal page → STT → fake engine → per-reply emotional TTS → audio; `firstAudioMs` logged | T-CM4 alone | Sat ~08:00 |
| M1 | **Text loop** with the fake engine: web → server text mode → SSE → web | T-CM5 alone | Sat ~09:00 |
| M2 | Real engine in the CLI with `SPEAKER=template`; then LlmSpeaker with a fake LLM | T-CM2 (+ T-CM3) | Sat ~12:00 |
| M3 | Voice in our web page (T-CM5) with the T-CM4 agent, fake engine | T-CM4 + T-CM5 | Sat ~13:00 |
| M4 | Voice + real engine (`ENGINE=real`, `SPEAKER=template`, then `llm` after a human yes); firstAudioMs per turn in the logs; one-laptop `npm run demo` | all, checked by T-CM6 | Sat ~17:00 |
| M5 | Two personas of one case demoable back to back; runbook rehearsed; backup video recorded (T-S12) | all, checked by T-CM6 | Sun ~06:00 |

Stage 2 work starts only after M4 is green.

## 6. Environment variables

All in `.env` at the repo root (gitignored); `.env.example` (T-CM6) lists them with placeholders.
The browser never sees any of them.

| Var | Used by | Default / example |
|---|---|---|
| `OPENAI_API_KEY` | agent, server (text mode), engine live tests | — |
| `LIVEKIT_URL` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | agent, server, token script | local dev: `ws://localhost:7880`, `devkey`, `secret` |
| `ENGINE` | agent, server | `fake` \| `real` (default `fake` until M2) |
| `SPEAKER` | engine (`loadEngineConfig` → `EngineConfig.speaker`) | `template` (default, free) \| `llm` |
| `SPEAKER_MODEL` | engine | `gpt-5.4-mini` (candidates: `gpt-5.4-nano`, `gpt-4.1-mini`; T-CM3 probe decides) |
| `ANALYZER_MODEL` · `ANALYZER_TIMEOUT_MS` | engine (stage 2) | unset = rules only · `250` |
| `STT_MODEL` · `TTS_MODEL` | agent | `gpt-4o-transcribe` · `gpt-4o-mini-tts` |
| `CASES_DIR` · `VIP_LOG_DIR` | engine, server, agent | `cases` · `logs` |
| `PORT` · `WEB_ORIGIN` | server | `8787` · `http://localhost:5173` |
| `VIP_LIVE` | tests | unset; `1` enables live tests (`npm run test:live`, human "yes" first) |

## 7. Run commands (target state)

```bash
npm ci                                        # after every pull (NOT npm install, see §8)
npm run check                                 # typecheck + tests (no paid calls)
npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer   # CLI, SPEAKER=template is free
livekit-server --dev                          # local LiveKit (brew install livekit; T-CM6 install script)
npm run token -w @vip/agent -- --case angina-stable-001 --persona P-downplayer   # voice slice: token + dispatch (T-CM4)
npm run dev -w @vip/agent                     # LiveKit worker (once: npx livekit-agents download-files)
npm run dev -w @vip/server                    # http://localhost:8787/api/health (T-CM5)
npm run dev -w @vip/web                       # http://localhost:5173 (Vite proxies /api → :8787)
npm run demo                                  # T-CM6: livekit-server + server + agent + web in one terminal (concurrently)
```

## 8. Conventions

- **Branch per task:** `t-cm2-engine`, `t-cm3-persona`, `t-cm4-voice`, `t-cm5-web`, `t-cm6-demo`; merge to `main` at every working checkpoint (`main` must run).
- **Claim first:** set your line in `coordination/BOARD.md` to `doing`, push, then code (CLAUDE.md §2.1).
- **Stage 1 first:** work the Stage-1 checkpoints in order; Stage 2 only after M4 (§5). Each checkpoint is ≤ 1 h and has its own ✔.
- **Plan each checkpoint before coding:** every checkpoint starts with a fine-grained planning step. Write down
  (in your status file under "Now working on", or as a plan-mode plan): the files you will create or change, the
  functions/classes with signatures, the tests you will write first, the library check (which existing dep or
  npm package covers it, CLAUDE.md §4), and risks / open questions. Get an OK from your human (subagents: from the
  coordinating session) before implementing. Re-plan when the checkpoint turns out bigger than ~1 h.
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
- **Tests:** vitest in each package's `test/`; every bug found gets a regression test. Default `npm test` **never** calls OpenAI or LiveKit (fakes: `@vip/shared/testing`, inline fake `LlmClient`s, `SPEAKER=template`). Live tests: `describe.skipIf(!process.env.VIP_LIVE)`, run only after the human said yes.
- **No paid calls** without the human's explicit yes (CLAUDE.md §4 budget). Estimate cost first.
- **Library first:** before writing a module, check existing deps, then npm. Each brief lists libraries as *installed* or *stage 2*; record choices in [`docs/reference-links.md`](../reference-links.md). Use docs for the pinned version.
- **Docstrings:** JSDoc on every function (description, `@param`, `@returns`).
- **Done** = acceptance criteria of the brief met, tests green, `npm run check` passes, board + status file updated, MESSAGES line posted, pushed.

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
- **Providers:** STT/TTS behind the LiveKit plugins, the Speaker LLM behind `LlmClient` (D-CM3) — swap vendors in one place.
- **`TurnAnalyzer`:** rules now → `LlmAnalyzer` (with timeout) later, same interface.
- **`Speaker`:** `template` / `llm` via `EngineConfig.speaker` and `EngineDeps.speakers`; more modes = one more entry.
- **`CaseRepository`:** files now → generated cases from a case factory later.
- **Results / exam lookups (K10):** a later `vip.*` topic (e.g. `vip.exam`) plus an HTTP endpoint; deterministic lookups from the case file.
- **Debrief / feedback (K13), consistency checker (T-CM7), benchmark (T-CM8):** consume `TurnLogLine` (§3) offline; no hook in the hot path.

## 10. Answered questions and what is still open

Answered 2026-11-28 (clemens): **LiveKit** → local `livekit-server --dev`, no Cloud (D-CM6) · **privacy** → OpenAI
outside the EU is fine for the demo (D-CM7) · **contracts** → CM owns them; additive changes by task owners, breaking
ones need CM's OK (D-CM8 amended by D-CM9) · **no filler audio**: the ~1.3 s target (H-10) is measured to the first
audio of the real answer (`TurnLatency.firstAudioMs`) · **plan revision** → server to T-CM5, voice slice first,
Stage 1/2, T-CM6 (D-CM10).

Still open:

1. **Speaker model:** needs one short paid latency probe (first-token time, ~10 calls per model, a few cents) — T-CM3 asks its human for the yes and runs it.
2. **Tutor view in the pitch:** Stage 1 has only a raw-JSON debug toggle; the full tutor panel is Stage 2.
