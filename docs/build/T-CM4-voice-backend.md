# T-CM4 — Voice backend (LiveKit agent worker + HTTP server)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md),
> `coordination/CONTRACTS.md` §2, §3, §4, §5, `packages/shared/src/{protocol,runtime,turnlog}.ts`,
> `packages/shared/src/testing/fakeEngine.ts`. Branch: `t-cm4-voice` · Board: `T-CM4` · Area: `voice`.

## 1. Goal

Run the patient engine behind two transports: a **LiveKit Agents (Node) worker** for voice
(OpenAI STT → engine → OpenAI TTS with per-reply emotion instructions, persona turn timing,
interruptions, latency per turn) and a **Fastify HTTP server** that lists cases, creates sessions
(LiveKit token + agent dispatch, or an in-process text session with SSE). Starts **now** with the
fake engine (`ENGINE=fake`); switches to the real engine with one env var.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/agent/` (src, test, tsconfig) | `packages/engine/**` (T-CM2/T-CM3) — consume `@vip/engine` exports only |
| `apps/server/` (src, test, tsconfig) | `apps/web/**` (T-CM5) |
| `.env.example` (all vars from README §6) | `packages/shared/src` (contract changes via MESSAGES + CONTRACTS bump) |
| Contract sections §2 (room protocol) and §4 (HTTP) once claimed | |
| `apps/{agent,server}/package.json` (add deps you need, announce) | |

## 3. Interfaces

**Consumes:** `PatientEngineFactory`, `PatientEngine`, `PatientReply`, `ReplyResult`, `SpokenReport`,
`CommitResult`, `CaseRepository`, `EngineConfig` (`runtime.ts`); from `@vip/engine` (T-CM2):
`createEngineFactory`, `FileCaseRepository`, `toCaseSummary`, `loadEngineConfig`, `createTurnLogger`,
`buildTurnLogLine`, `createOpenAiLlmClient` / `FakeLlmClient` (T-CM3); fake: `fakeEngineFactory` from `@vip/shared/testing`.

**Implements:** HTTP API (`protocol.ts`: `CaseSummary`, `CreateSessionRequest/Response`, `TextTurnRequest`,
`TextTurnEvent`, `EndSessionResponse`, `ApiError`), room protocol sender side (`AGENT_NAME`,
`DispatchMetadata`, `TOPICS`, `VipStateEvent`, `TurnDebug`, `TurnLatency`) and receiver of `VipControlMessage`,
turn-log writing (`TurnLogLine`, `mode: "voice" | "text"`).

**Before T-CM2 lands:** load cases with a 10-line `RawCaseRepository` (JSON.parse of `cases/*.case.json`,
no validation) behind the `CaseRepository` interface and a local `toCaseSummary`; delete both when
`@vip/engine` exports them. Turn logs: write `JSON.stringify(line)` lines until `createTurnLogger` exists.

## 4. Behaviour spec — HTTP server (`apps/server`)

Fastify on `PORT` (8787), prefix `/api`, JSON, CORS only for `WEB_ORIGIN` (Vite dev, `http://localhost:5173`).
Body validation with zod (or Fastify JSON schema from `z.toJSONSchema`). Errors: `ApiError` body.

| Method + path | Request | Response | Notes |
|---|---|---|---|
| `GET /api/health` | — | `{ ok: true, engine: "fake"\|"real", voice: boolean }` | `voice` = LiveKit env present |
| `GET /api/cases` | — | `CaseSummary[]` | via `toCaseSummary`: no facts, truth, conditions or persona rules |
| `POST /api/sessions` | `CreateSessionRequest` | 201 `CreateSessionResponse` | 400 unknown case/persona; 503 voice without LiveKit env |
| `POST /api/sessions/:id/turns` | `TextTurnRequest` | `text/event-stream` of `TextTurnEvent` | text sessions only; 404 unknown, 409 turn in flight, 400 voice session |
| `POST /api/sessions/:id/end` | — | `EndSessionResponse` | text; voice sessions end via `vip.control` (return 400) |

**Voice session:** `sessionId = crypto.randomUUID()`, `roomName = "vip-" + sessionId`,
`AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {identity: "student-" + sessionId, ttl: "15m"})`,
`addGrant({roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true})`,
`at.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta satisfies DispatchMetadata) })] })`
(`RoomConfiguration`, `RoomAgentDispatch` are exported by `livekit-server-sdk` 2.20.1; alternative: `AgentDispatchClient.createDispatch`).
Return `{mode:"voice", sessionId, livekitUrl: LIVEKIT_URL, token: await at.toJwt(), roomName}`. Secrets never leave the server.

**Text session:** create the engine in-process (`ENGINE` switch), keep `Map<sessionId, {engine, busy, logger, createdAt}>`, expire after 30 min idle.
Per `POST …/turns`:

1. `{kind:"open"}` → `engine.open()`; `{kind:"student", text}` → `engine.respond(text, {signal})` (signal aborts when the client disconnects).
2. Send `state` `patient_emotion` (from `reply.plan.affect`), then `patient_delta` per clean delta, then `patient_done {turn, text, emotion}`.
3. Commit: `engine.commit(replyId, {heardText: full clean text, interrupted: false})`; if the client aborted, commit the sent prefix with `interrupted: true`.
4. If `debug`: `state` `turn_debug` (TurnDebug + commit + rapport + affect + latency + snapshot); latency `firstAudioMs` = request start → first delta.
5. If `reply.plan.end`: `state` `session_ended {reason:"end_trigger"}`. Write a `TurnLogLine` (`mode:"text"`). Close the stream.

The first `POST /turns` of a session must be `{kind:"open"}` (400 otherwise). Also emit `session_started` as the first `state` event of the open turn.

## 5. Behaviour spec — agent worker (`apps/agent`)

Entry: `defineAgent({ prewarm, entry })` + `cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }))`
(`WorkerOptions` is an alias of `ServerOptions` in 1.11). `agentName` set ⇒ explicit dispatch only (the server's token dispatches it).

`prewarm`: load Silero VAD (`silero.VAD.load()`) into `proc.userData`.

`entry(ctx)`:

1. `await ctx.connect()`; parse `ctx.job.metadata` with zod as `DispatchMetadata`.
2. Load the case, create the engine (`ENGINE=fake|real`; real: `createEngineFactory()`, LLM client from T-CM3, config from `loadEngineConfig(process.env)`).
3. `new voice.AgentSession({ vad, stt: new openai.STT({ model: STT_MODEL, language: "en" }), llm: <placeholder, see gotchas>, tts: new openai.TTS({ model: TTS_MODEL, voice: profile.voice.ttsVoice }), turnHandling: …persona timing… })`.
4. `session.start({ agent: new PatientAgent(engine, …), room: ctx.room })` with room text input enabled (for `lk.chat`).
5. Register `room.registerTextStreamHandler(TOPICS.control, …)`; publish `session_started`.

Hook mapping (`class PatientAgent extends voice.Agent`, verified in `@livekit/agents` 1.11 `dist/voice/agent.d.ts`):

| LiveKit hook / event | Engine call | Notes |
|---|---|---|
| `onEnter()` | `reply = await engine.open()` | speak it with `session.say(ReadableStream.from(reply.text))` (or `generateReply()` → `llmNode`); set `this.current = reply` first |
| `onUserTurnCompleted(chatCtx, newMessage)` | `reply = await engine.respond(newMessage.textContent, {signal, studentInterrupted})` | store as `this.current`; `studentInterrupted` = previous assistant item was `interrupted`; empty text → skip (`StopResponse`) |
| `llmNode(chatCtx, toolCtx, modelSettings)` | stream `this.current.text` | return `ReadableStream<string>`; publish `patient_emotion` before the first delta; `cancel()` aborts the reply's AbortController |
| `ttsNode(text, modelSettings)` | uses `this.current.tts` | build `new openai.TTS({model, voice, speed, instructions})` for this reply (cache by `voice+instructions`), wrap in `tts.StreamAdapter` with a sentence tokenizer, mirror `Agent.default.ttsNode` (`dist/voice/agent.js` ≈ l. 422); text is already clean — strip nothing |
| `transcriptionNode` | default | patient transcript on `lk.transcription` is the clean text |
| `conversation_item_added` (role assistant) | `engine.commit(current.replyId, {heardText: item.textContent, interrupted: item.interrupted})` | then `TurnLogLine` + `turn_debug` (if debug); if `plan.end` → `session_ended` |
| `user_input_transcribed` (final) | — | STT timing; nothing to engine |
| `user_state_changed` → listening / `agent_state_changed` → speaking | — | t0 and first audio for `TurnLatency.firstAudioMs` |
| `metrics_collected` | — | `EOUMetrics.endOfUtteranceDelayMs` → `sttMs`-ish, TTS `ttfb` → `ttsFirstAudioMs`; LLM metrics come from `ReplyResult.timings` (no LiveKit LLM plugin in the loop) |
| `agent_false_interruption`, `error`, `close` | — | log event; `error` → `vip.state error`; `close` → `session_ended` |
| `vip.control {end_session}` | `engine.snapshot()` | `session_ended {reason:"user"}`, then `session.close()` / disconnect |
| `vip.control {set_debug}` | — | toggle `turn_debug` sending |

Persona timing → `turnHandling` (field names in `dist/voice/turn_config/*.d.ts`, ms):
`{ turnDetection: new livekit.turnDetector.EnglishModel(), endpointing: { minDelay: timing.minEndpointingMs, maxDelay: timing.maxEndpointingMs }, interruption: { minDuration: timing.minInterruptionMs }, preemptiveGeneration: { enabled: false } }`.
The old top-level `minEndpointingDelay` etc. are deprecated in 1.11.

Publishing `vip.state`: `ctx.room.localParticipant.sendText(JSON.stringify(event), { topic: TOPICS.state })`.
`patient_emotion` always; `turn_debug` only when `DispatchMetadata.debug` (or `set_debug`) is true.

**ENGINE switch:** `fake` → `fakeEngineFactory` (no LLM, no OpenAI chat cost; STT/TTS still cost); `real` → `@vip/engine`. `SPEAKER=template` gives the real engine without LLM cost.

## 6. Libraries (check for a library before writing new code)

| Need | Use | Status |
|---|---|---|
| Voice agent, VAD, turn detector, OpenAI STT/TTS | `@livekit/agents` 1.11.0, `@livekit/agents-plugin-silero` / `-livekit` / `-openai` 1.11.0 | installed |
| Room API in the worker (`sendText`, `registerTextStreamHandler`) | `@livekit/rtc-node` 1.2.3 | installed |
| Tokens, dispatch | `livekit-server-sdk` 2.20.1 (`AccessToken`, `RoomConfiguration`, `RoomAgentDispatch`, `AgentDispatchClient`) | installed |
| HTTP | `fastify` 5.12.8, `@fastify/cors` 11.4.3 | installed |
| SSE | `@fastify/sse` (official, 0.x) or `fastify-sse-v2` 4.x — pick one, check POST support | to add |
| Validation, env | `zod` 4.6.7, `dotenv` 18.0.10 (`import "dotenv/config"` with path to repo-root `.env`) | installed |
| Logging | Fastify's built-in pino logger; turn logs via T-CM2's `createTurnLogger` | installed |
| HTTP tests | `fastify.inject()` | built in |

## 7. Plan with checkpoints (each ≤ ~1–2 h, push at each)

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

1. **Server skeleton + fake engine** (1.5 h): health, cases (raw repo), text sessions, SSE turns, end; `.env.example`. ✔ `curl -N` shows deltas; inject tests green. **→ M1 with T-CM5**
2. **Voice tokens + dispatch** (0.5 h): `POST /api/sessions {mode:"voice"}`. ✔ token decodes with roomConfig.agents[0].agentName = `vip-patient`.
3. **Agent worker with fake engine** (2 h): entry, PatientAgent hooks, placeholder LLM, opener via `say`, commit on `conversation_item_added`, `vip.state` events. Needs LiveKit (README §9 Q1) and `npx livekit-agents download-files`. ✔ talk in LiveKit Agents Playground or T-CM5's page; patient answers with the fake engine. **→ M3**
4. **Per-reply TTS instructions + persona timing** (1.5 h): ttsNode override, `turnHandling` mapping. ✔ two personas audibly differ in voice/tone; P-impatient answers faster after you stop.
5. **Latency + turn logs** (1 h): `TurnLatency` per turn, `TurnLogLine` per commit, `turn_debug`. ✔ log shows `firstAudioMs` per turn; p50 printed at session end.
6. **Real engine** (0.5–1 h, when T-CM2 is done): `ENGINE=real` in server and agent, `SPEAKER=template` first, then `llm` after the human's yes. **→ M4**
7. **Interruptions** (1 h): barge-in aborts the Speaker; commit with truncated text; check unheard facts stay hidden (turn log).

## 8. Test plan

Default tests use `fakeEngineFactory` and never open LiveKit or OpenAI connections.

- `server/test/api.test.ts` (`fastify.inject`): health; `GET /api/cases` returns 3 cases × 2 personas and no key named `facts`, `truth`, `rules`, `conditions` anywhere in the JSON; `POST /api/sessions` text → 201 `{mode:"text"}`; unknown persona → 400 `ApiError`; voice without env → 503; voice with dummy env → token JWT whose payload contains `roomConfig.agents[0].agentName === "vip-patient"` and metadata JSON with sessionId/caseId/personaId.
- `server/test/sse.test.ts`: open turn → events in order `state(session_started)`, `state(patient_emotion)`, `patient_delta+`, `patient_done`; student "Do you smoke?" → `patient_done.text === "Now and then."` (fake engine); `turn_debug` present only with `debug:true`; second concurrent turn → 409; first turn not `open` → 400; `end` → snapshot.
- `agent/test/mapping.test.ts`: pure helpers only (extract them): `timingToTurnHandling(profile.timing)`, `latencyFrom(events)`, `toTurnDebug(plan, commit, …)`, `parseDispatchMetadata` (bad JSON → error), control-message parsing. No LiveKit runtime in tests.
- Manual check (write it into the PR/status file): 5-minute voice chat per persona with the fake engine, then real engine; note p50 `firstAudioMs`, any stuck turns, interruption behaviour.

## 9. Acceptance criteria

- `npm run check` green; default tests make no network calls.
- Text mode works end to end with `ENGINE=fake` and `ENGINE=real` (curl + T-CM5).
- Voice: browser joins via server token, agent is dispatched, opener is spoken, 10 turns work, end via `vip.control`.
- Per-reply TTS instructions applied (log `ttsInstructions`); persona timing applied (log the `turnHandling` used).
- One `TurnLogLine` per committed turn with `latency.firstAudioMs` in voice mode.
- `turn_debug` never sent when `debug` is false. `.env.example` complete; no secret in logs or responses.

## 10. Risks and gotchas (verified against the installed versions)

- **The session needs an `llm` instance** even though `llmNode` is overridden: `agent_activity.js` returns early on user turns when `this.llm === undefined` and `generateReply()` throws "trying to generate reply without an LLM model". Pass a placeholder (e.g. `new openai.LLM({ model: "gpt-4.1-mini" })`, never called because `llmNode` never delegates) — verify no request is made (watch the OpenAI usage log).
- OpenAI TTS plugin: options `{model, voice, speed, instructions}`; **`updateOptions` does not accept `instructions`**, but `synthesize()` reads them at call time → construct a TTS per reply (or per affect change) in `ttsNode`. OpenAI TTS is non-streaming (`capabilities.streaming = false`), so audio starts after the first full sentence; short first sentences matter.
- gpt-4o-mini-tts has **no inline audio tags**; engine text is already clean (markup stripped by the engine). Never pass `[sighs]` to TTS.
- STT plugin defaults to `useRealtime: true` (streaming with interim results). Models: `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, `gpt-realtime-whisper`, `gpt-transcribe` … Measure which gives the lowest end-of-speech → final transcript; the `keywords` option can bias medical/lay terms.
- `preemptiveGeneration` would call `llmNode` before `onUserTurnCompleted` → disable it (or make the engine idempotent per transcript; stretch).
- Turn detector model files: run `npx livekit-agents download-files` once (the `download-files` subcommand of `cli.runApp` is deprecated since 1.4.4).
- `conversation_item_added` text is what was committed to the chat context (truncated on interruption) — that is the `heardText`. Make sure the opener (via `say`) also produces an item and gets committed.
- Explicit dispatch: worker `agentName` must equal `AGENT_NAME` ("vip-patient"); without a dispatch in the token the agent never joins.
- LiveKit local dev server: `livekit-server --dev` (keys `devkey`/`secret`, `ws://localhost:7880`); not installed yet — `brew install livekit` or Docker. LiveKit Cloud: only env vars differ.
- Browser autoplay: audio starts only after a user gesture (T-CM5's Start button) — coordinate.
- SSE through the Vite proxy: disable compression/buffering, send `Cache-Control: no-cache`, flush per event.
- OpenAI STT/TTS run outside the EU (README §9 Q5) — synthetic cases and team voices only.

## 11. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM4 done: server (npm run dev -w @vip/server, :8787, /api/* per CONTRACTS §4) + agent (npm run dev -w @vip/agent, agentName vip-patient, §2 events); ENGINE=fake|real; voice p50 firstAudioMs = <n> ms (<model set>); .env.example updated. Known gaps: …`
