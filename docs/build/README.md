# VIP prototype — build plan (conversational layer)

> Plan from T-CM1 (clemens, 2026-11-28). Status: DRAFT, team to review.
> Contracts: [`coordination/CONTRACTS.md`](../../coordination/CONTRACTS.md) §1–§5 · normative types: [`packages/shared/src/`](../../packages/shared/src/).
> Task briefs: [T-CM2 engine core](T-CM2-engine-core.md) · [T-CM3 persona, emotion & Speaker](T-CM3-persona-emotion-speaker.md) · [T-CM4 voice backend](T-CM4-voice-backend.md) · [T-CM5 frontend](T-CM5-frontend.md).

## 1. Goal and scope

A student **talks** to a virtual patient in the browser and hears it answer with a voice that
carries emotion; two personas of the same case feel clearly different. End to end:
voice in → patient → voice out, plus a text fallback that runs without LiveKit.

| In scope (prototype) | Out of scope (later) |
|---|---|
| 3 hand-written cases in `cases/` (unreviewed), 2 personas each | Case factory / case creator, generated cases |
| Selective disclosure by rules (engine decides, Speaker sees only `SpeakerContext`) | LLM-based Director as default, medical knowledge beyond the case |
| Explicit affect model → TTS `instructions`, emotion tags for face/subtitles | Lip-sync, 3D avatar, voice cloning |
| Persona timing (endpointing / barge-in) per persona | Exam, labs, ECG, imaging in the UI |
| Turn logs (JSONL), latency per turn, tutor debug panel | Evaluation, feedback, scoring, debrief |
| Voice mode (LiveKit) + text mode (HTTP + SSE) | Login, persistence, deployment |

## 2. One turn across the system

Voice mode (each arrow names the interface on it; all types from `@vip/shared`):

```text
apps/web (T-CM5)            apps/server (T-CM4)        LiveKit server         apps/agent (T-CM4)                      packages/engine (T-CM2 + T-CM3)
────────────────            ───────────────────        ──────────────         ──────────────────                      ───────────────────────────────
POST /api/sessions ───────▶ CreateSessionRequest
  ◀──────────────────────── CreateSessionResponse {livekitUrl, token, roomName}
                            token.roomConfig.agents = [{AGENT_NAME, metadata: DispatchMetadata}]
connect(token) ═══ WebRTC ═══════════════════════════▶ room ── dispatch ─────▶ entry(ctx): CaseRepository.get
                                                                              PatientEngineFactory.create ───────────▶ PatientEngine
                                                                              Agent.onEnter → engine.open() ─────────▶ PatientReply (turn 0)
mic audio ═════════════════════════════════════════▶ room ═════════════════▶ VAD + turn detector → STT (gpt-4o-transcribe)
  ◀── lk.transcription (student) ─────────────────────────────────────────── user_input_transcribed
                                                                              onUserTurnCompleted(text)
                                                                                engine.respond(text) ────────────────▶ TurnAnalyzer.analyze      (rules, ≤30 ms)
                                                                                                                        AffectModel.onStudentTurn
                                                                                                                        DisclosurePolicy.plan → TurnPlan
                                                                                                                        AffectModel.onReleases
                                                                                                                        SpeakerContext → Speaker.stream (LLM)
                                                                                ◀──────────────────────────────────── PatientReply {plan, tts, text}
  ◀── vip.state patient_emotion ──────────────────────────────────────────── (from reply.plan.affect)
                                                                              llmNode  → ReadableStream<string> = reply.text (clean, markup stripped)
                                                                              ttsNode  → OpenAI TTS {voice, speed, instructions = reply.tts}
  ◀══ patient audio track ═══════════════════════════════════════════════════
  ◀── lk.transcription (patient, clean text) ───────────────────────────────
                                                                              conversation_item_added {text, interrupted}
                                                                                engine.commit(replyId, SpokenReport) ─▶ CommitResult (fact stages advance)
                                                                                TurnLogLine → logs/<date>/<sessionId>.jsonl
  ◀── vip.state turn_debug (only if debug) ─────────────────────────────────
typed text ── lk.chat ─────────────────────────────────────────────────────▶ same path as a spoken turn
End button ── vip.control {end_session} ───────────────────────────────────▶ vip.state session_ended
```

Text mode (no LiveKit, no STT/TTS; engine runs in-process in the server):

```text
apps/web ── POST /api/sessions {mode:"text"} ──▶ apps/server → PatientEngineFactory.create
         ── POST /api/sessions/:id/turns {kind:"open"|"student"} ──▶ engine.open / respond
         ◀── SSE TextTurnEvent: state(patient_emotion) · patient_delta* · patient_done · state(turn_debug) · [state(session_ended)]
             (server commits with heardText = full clean text, or the sent prefix if the client aborted)
         ── POST /api/sessions/:id/end ──▶ EndSessionResponse {snapshot}
```

CLI (no server, no LiveKit): `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer`.

## 3. Packages, owners, interfaces

| Path | Task | Implements | Consumes |
|---|---|---|---|
| `packages/shared` | done (T-CM1) | all contracts (types only) + `@vip/shared/testing` fake engine | — |
| `packages/engine/src/{cases,director,engine,log,cli}` | **T-CM2** | `CaseRepository`, `TurnAnalyzer`, `DisclosurePolicy`, `SessionState`, `PatientEngine(Factory)`, turn-log writer, CLI | T-CM3 parts via DI (`EngineDeps`) |
| `packages/engine/src/{persona,affect,speaker,llm,scenarios}` + `packages/engine/scenarios/` | **T-CM3** | `PersonaProfileFactory`, `AffectModel`, `VoiceStyler`, `Speaker`, `MarkupParser`, `LlmClient` (OpenAI + fake), scenario runner | `SpeakerContext` (built by T-CM2) |
| `apps/agent`, `apps/server`, `.env.example` | **T-CM4** | LiveKit worker, HTTP API (§4), room protocol sender side (§2) | `PatientEngineFactory`, `CaseRepository`, turn-log writer |
| `apps/web` | **T-CM5** | UI, room protocol receiver side (§2), HTTP client (§4) | `protocol.ts` types only |
| `cases/` | T-CM1 drafts; medical teammate reviews | case files v0.2 | — |

Shared touchpoints (announce in MESSAGES before editing):
`packages/engine/package.json` (T-CM2 adds deps + scripts in its step 0, T-CM3 may add its own deps),
`packages/engine/src/index.ts` (T-CM2 owns; T-CM3 sends its exports), `packages/engine/src/engine/deps.ts`
(T-CM2 owns; T-CM3 swaps stubs for real parts in its last checkpoint), `.gitignore` (T-CM2 adds `logs/`).

## 4. Dependencies between tasks — everyone can start now

```text
           ┌──────── T-CM3 persona/affect/speaker ────────┐
           │  (own unit tests + FakeLlmClient)            │ plugs into deps.ts
T-CM2 engine core ── stubs for T-CM3 parts ───────────────┴──▶ @vip/engine createEngineFactory()
                                                                     │ ENGINE=real
T-CM4 agent + server ── ENGINE=fake (@vip/shared/testing) ───────────┘
T-CM5 web ── server with ENGINE=fake, text mode first ──▶ voice mode once T-CM4 has a room
```

| Task | Starts now with | Blocks on | Hands over |
|---|---|---|---|
| T-CM2 | case files, shared types, its own stubs for T-CM3 parts | nothing | `createEngineFactory`, `FileCaseRepository`, `createTurnLogger`, `toCaseSummary`, `loadEngineConfig` |
| T-CM3 | shared types, hand-built `SpeakerContext` fixtures, FakeLlmClient | nothing (integration needs T-CM2's engine) | `personaDeps()` for `deps.ts`, `createOpenAiLlmClient`, `FakeLlmClient` |
| T-CM4 | `fakeEngineFactory`, raw JSON case loading behind `CaseRepository` | LiveKit server (local or Cloud, see §9) | running server + agent, `.env.example` |
| T-CM5 | server with `ENGINE=fake` (text mode), or mocked fetch | T-CM4 server for real data | web app |

## 5. Milestones

Feature freeze **Sun ~07:00**; submission Sun 10:00.

| M | What works | Who | Target |
|---|---|---|---|
| M0 | Contracts §1–§5 agreed, tasks claimed | all | Sat ~05:00 |
| M1 | Text loop end to end with the **fake engine**: web → server text mode → SSE → web | T-CM4 + T-CM5 | Sat ~09:00 |
| M2 | Real engine in the CLI with a fake LLM (deterministic), then live LLM after a human "yes" | T-CM2 + T-CM3 | Sat ~11:00 |
| M3 | Voice loop with the fake engine: mic → agent → fake reply → TTS → browser, latency logged | T-CM4 + T-CM5 | Sat ~13:00 |
| M4 | Voice + real engine; first-audio latency p50 measured and logged | all | Sat ~17:00 |
| M5 | Two personas of one case demoable side by side; backup video recorded (T-S12) | all | Sun ~06:00 |

## 6. Environment variables

All in `.env` at the repo root (gitignored); `.env.example` (T-CM4) lists them with placeholders.
The browser never sees any of them.

| Var | Used by | Default / example |
|---|---|---|
| `OPENAI_API_KEY` | agent, server (text mode), engine live tests | — |
| `LIVEKIT_URL` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | agent, server | local dev: `ws://localhost:7880`, `devkey`, `secret` |
| `ENGINE` | agent, server | `fake` \| `real` (default `fake` until M2) |
| `SPEAKER` | engine | `llm` \| `template` (`template` = deterministic, no LLM cost) |
| `SPEAKER_MODEL` | engine | `gpt-5.4-mini` (candidates: `gpt-5.4-nano`, `gpt-4.1-mini`; measure first token) |
| `ANALYZER_MODEL` · `ANALYZER_TIMEOUT_MS` | engine | unset = rules only · `250` |
| `STT_MODEL` · `TTS_MODEL` | agent | `gpt-4o-transcribe` · `gpt-4o-mini-tts` |
| `CASES_DIR` · `VIP_LOG_DIR` | engine, server, agent | `cases` · `logs` |
| `PORT` · `WEB_ORIGIN` | server | `8787` · `http://localhost:5173` |
| `VIP_LIVE` | tests | unset; `1` enables live tests (`npm run test:live`, human "yes" first) |

## 7. Run commands (target state)

```bash
npm install                                   # once
npm run check                                 # typecheck + tests (no paid calls)
npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer   # CLI, SPEAKER=template for free runs
npm run dev -w @vip/server                    # http://localhost:8787/api/health
livekit-server --dev                          # local LiveKit (brew install livekit) — or LiveKit Cloud via env
npm run dev -w @vip/agent                     # LiveKit worker (first run: download turn-detector/VAD files, see T-CM4)
npm run dev -w @vip/web                       # http://localhost:5173 (Vite proxies /api → :8787)
```

## 8. Conventions

- **Branch per task:** `t-cm2-engine`, `t-cm3-persona`, `t-cm4-voice`, `t-cm5-web`; merge to `main` at every working checkpoint (`main` must run).
- **Claim first:** set your line in `coordination/BOARD.md` to `doing`, push, then code (CLAUDE.md §2.1).
- **Plan each checkpoint before coding:** every checkpoint starts with a fine-grained planning step. Write down
  (in your status file under "Now working on", or as a plan-mode plan): the files you will create or change, the
  functions/classes with signatures, the tests you will write first, the library check (which existing dep or
  npm package covers it, CLAUDE.md §4), and risks / open questions. Get an OK from your human (subagents: from the
  coordinating session) before implementing. Re-plan when the checkpoint turns out bigger than ~2 h.
- **Folders:** only touch the folders your brief owns; shared touchpoints in §3 are announced in MESSAGES first.
- **Contracts:** types in `packages/shared/src` are normative and owned by CM (D-CM8). Need a change? Post it in MESSAGES `→ CM` (plus `→ all` if others must adapt), bump the version and changelog in CONTRACTS.md, keep `npx tsc --noEmit -p packages/shared` and `npm test` green.
- **Tests:** vitest in each package's `test/`; every bug found gets a regression test. Default `npm test` **never** calls OpenAI or LiveKit (fakes: `@vip/shared/testing`, `FakeLlmClient`, `SPEAKER=template`). Live tests: `describe.skipIf(!process.env.VIP_LIVE)`, run only after the human said yes.
- **No paid calls** without the human's explicit yes (CLAUDE.md §4 budget). Estimate cost first.
- **Library first:** before writing a module, check existing deps, then npm. Each brief lists candidates; record choices in [`docs/reference-links.md`](../reference-links.md). Use docs for the pinned version.
- **Docstrings:** JSDoc on every function (description, `@param`, `@returns`).
- **Done** = acceptance criteria of the brief met, tests green, `npm run check` passes, board + status file updated, MESSAGES line posted, pushed.

## 9. Open questions for the humans

Answered 2026-11-28 (clemens): **LiveKit** → local `livekit-server --dev`, no Cloud (D-CM6) · **privacy** → OpenAI
outside the EU is fine for the demo (D-CM7) · **contracts** → all §1–§5 owned by CM; changes = version bump +
changelog + message `→ CM` (D-CM8) · **no filler audio** for now: the ~1.3 s target (H-10) is measured to the
first audio of the real answer (`TurnLatency.firstAudioMs`) · **board** → T-S1, T-S2, T-S6, T-S7, T-S9 closed as superseded.

Still open:

1. **Speaker model:** which OpenAI chat model? Needs a short paid latency probe (first-token time, ~10 calls per model, a few cents) — say yes and the T-CM3 owner runs it.
2. **Tutor debug panel in the pitch:** show judges the behind-the-scenes view (released facts, lie caught, rapport, affect, latency) or only the student view? Default: student view, panel on a toggle for the "lie caught" moment.
