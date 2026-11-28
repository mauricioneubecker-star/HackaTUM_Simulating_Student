# T-CM5 — HTTP server + frontend (Fastify + React/Vite)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 diagram, §8 conventions),
> `coordination/CONTRACTS.md` §2 and §4, `packages/shared/src/protocol.ts`, `packages/shared/src/testing/`
> (fake engine + golden fixtures). Branch: `t-cm5-web` · Board: `T-CM5` · Area: `ui`.
> Since D-CM10 this task owns **`apps/server`** too (its only consumer is the web app).

## 1. Goal

A small, robust web app where a student picks a case and persona, reads the door note, and talks to the patient by
voice (LiveKit) or by typing (text mode over SSE, works without LiveKit), plus the HTTP server behind it. A simple
2D face shows the patient's emotion; live subtitles show both sides. A **debug toggle** (Stage 1: raw JSON of
`turn_debug`) shows what the engine did. Not needed: login, polish, routing libraries.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/server/` (src, test, tsconfig, package.json scripts) | `packages/engine/**` — the server consumes `@vip/engine` exports only |
| `apps/web/` (src, test, `index.html`, `vite.config.ts`, tsconfig, package.json scripts) | `apps/agent/**` (T-CM4) |
| | `packages/shared/src` — additive changes allowed (D-CM9); breaking: ask CM first |
| | `.env.example` (T-CM6) — post the vars you need in MESSAGES `→ CM` |

The web app imports **only** `@vip/shared` types and `@vip/shared/testing` fixtures in tests (no `@vip/engine`, no case files).

## 3. Interfaces

- **Server implements** HTTP API §4 (`protocol.ts`: `CaseSummary`, `CreateSessionRequest/Response`, `TextTurnRequest`,
  `TextTurnEvent`, `EndSessionResponse`, `ApiError`) and voice tokens with agent dispatch (`AGENT_NAME`, `DispatchMetadata`).
- **Server consumes** `PatientEngineFactory`, `CaseRepository`, `EngineConfig`, `TurnLogger` (`@vip/shared` types);
  from `@vip/engine` (T-CM2): `createEngineFactory`, `FileCaseRepository`, `toCaseSummary`, `loadEngineConfig`,
  `createTurnLogger`, `buildTurnLogLine`; fake: `fakeEngineFactory` from `@vip/shared/testing`.
  **Before T-CM2 lands:** a 10-line `RawCaseRepository` (JSON.parse of `cases/*.case.json`) + local `toCaseSummary`
  + 5-line JSONL `TurnLogger`; delete when `@vip/engine` exports them.
- **Web consumes** HTTP §4 and the LiveKit room (§2): `TOPICS.transcription` (`lk.transcription`, both speakers),
  `TOPICS.chat` (`lk.chat`, typed input), `TOPICS.state` (`vip.state`, JSON `VipStateEvent`), `TOPICS.control`
  (`vip.control`, JSON `VipControlMessage`).
- **Golden fixtures** (build without a running server/agent): `FIXTURE_CASES`, `FIXTURE_TEXT_OPEN_TURN`,
  `FIXTURE_TEXT_STUDENT_TURN`, `FIXTURE_VOICE_TURN` from `@vip/shared/testing`.

The browser never receives API keys; only the short-lived LiveKit token from the server.

## 4. Behaviour spec — HTTP server (`apps/server`)

Fastify on `PORT` (8787), prefix `/api`, JSON, CORS only for `WEB_ORIGIN` (Vite dev, `http://localhost:5173`).
Body validation with zod. Errors: `ApiError` body. `ENGINE=fake|real` switch; `SPEAKER` is read by
`loadEngineConfig` and applied inside the engine factory (never build a Speaker in the server).

| Method + path | Request | Response | Notes |
|---|---|---|---|
| `GET /api/health` | — | `{ ok: true, engine: "fake"\|"real", voice: boolean }` | `voice` = LiveKit env present |
| `GET /api/cases` | — | `CaseSummary[]` | via `toCaseSummary`: no facts, truth, conditions or persona rules |
| `POST /api/sessions` | `CreateSessionRequest` (`debug` default **false**) | 201 `CreateSessionResponse` | 400 unknown case/persona; 503 voice without LiveKit env |
| `POST /api/sessions/:id/turns` | `TextTurnRequest` | `text/event-stream` of `TextTurnEvent` | text sessions only; 404 unknown, 409 turn in flight, 400 voice session |
| `POST /api/sessions/:id/end` | — | `EndSessionResponse` (`snapshot` only if the session has debug) | text; voice sessions end via `vip.control` (return 400) |

**Voice session:** `sessionId = crypto.randomUUID()`, `roomName = "vip-" + sessionId`,
`AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {identity: "student-" + sessionId, ttl: "15m"})`,
`addGrant({roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true})`,
`at.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta satisfies DispatchMetadata) })] })`
(`livekit-server-sdk` 2.20.1; same code as T-CM4's `scripts/token.ts`). Return
`{mode:"voice", sessionId, livekitUrl: LIVEKIT_URL, token: await at.toJwt(), roomName}`.

**Text session:** create the engine in-process, keep `Map<sessionId, {engine, busy, debug, logger, createdAt}>`,
expire after 30 min idle. Per `POST …/turns` (route with `@fastify/sse`, e.g. `{ sse: 'only' }` or `'manual'`;
`reply.sse.send(asyncIterable)`; check the 0.6.2 README for POST):

1. `{kind:"open"}` → `engine.open()`; `{kind:"student", text}` → `engine.respond(text, {signal})` (signal aborts when the client disconnects). The first turn must be `open` (400 otherwise); the open turn starts with `state(session_started)`.
2. `state(patient_emotion)` (from `reply.plan.affect`), then `patient_delta` per clean delta, then `patient_done {turn, text, emotion}`.
3. Commit: `engine.commit(replyId, {heardText: full clean text, interrupted: false})`; if the client aborted, commit the sent prefix with `interrupted: true`.
4. If `debug`: `state(turn_debug)` (TurnDebug + commit + rapport + affect + latency + snapshot); `firstAudioMs` = request start → first delta.
5. If `reply.plan.end`: `state(session_ended {reason:"end_trigger"})` — `snapshot` only with debug. Write a `TurnLogLine` (`mode:"text"`). Close the stream.

Exact expected event order: `FIXTURE_TEXT_OPEN_TURN` / `FIXTURE_TEXT_STUDENT_TURN`.

## 5. Behaviour spec — web (`apps/web`)

```text
Picker ──Start──▶ Encounter (voice | text) ──End / session_ended──▶ End screen ──New──▶ Picker
```

**Picker.** Cases from `GET /api/cases`: door note, setting, `review` badge ("unreviewed"), persona cards (name,
age, sex). Mode switch voice/text (voice disabled with a hint if `GET /api/health` says `voice: false`). Debug
toggle (default off; remembered in localStorage, wrapped in try/catch). Start = the user gesture that unlocks audio.

**Encounter.**
- Header: door note (always visible), End button.
- **`PatientView` — the only place that renders the patient** (avatar-ready, README §9). Props:
  `{ emotion: {label: EmotionLabel; intensity: number} | null; speaking: boolean; avatarTrack?: TrackReference }`.
  Stage 1 renders the SVG face (~200 px: brows, eyes, mouth from `faceParams`; talking animation while `speaking`;
  neutral before the first `patient_emotion`). Later: if a participant with attribute `lk.publish_on_behalf`
  (`PARTICIPANT_ROLES.avatarAttribute`) publishes video, render its `<VideoTrack>` instead (detection lives in the
  voice container, which passes `avatarTrack`). No other component draws the patient or reads emotion for display.
- Subtitles: student and patient lines in order. Voice: `useTranscriptions()` (`lk.transcription`, key by segment
  id, interim patient text updates in place). Text: `patient_delta` appended, `patient_done` finalises.
- Input: voice → mic toggle, agent state (listening / thinking / speaking), typed input sent on `lk.chat`
  (`localParticipant.sendText(text, {topic: "lk.chat"})`; show it in the transcript yourself). Text → input box +
  send; disabled while a turn streams. `RoomAudioRenderer` mounted once in voice mode.
- Debug toggle on: a collapsible `<pre>` with the raw JSON of each `turn_debug` event. Off: not rendered, and
  `turn_debug` events are dropped by the reducer.

**End screen.** Transcript; "New session" button.

State machine (one reducer, `src/state/session.ts`, unit-tested):

```text
idle → loadingCases → picking → connecting → active{listening|thinking|speaking|streaming} → ending → ended
                        ▲            │ error (server down / LiveKit unreachable / agent not joining in 15 s)
                        └── error ◀──┘  (offer "switch to text mode")
```

**Student mode must never show** `turn_debug` content, persona `style`, fact ids or stages. Sessions are created
with `debug: debugToggle` (default false).

Implementation notes:
- Voice connect: `POST /api/sessions {mode:"voice", debug}` → `{livekitUrl, token}`. Start with the stable
  `LiveKitRoom` (or `new Room().connect(url, token)`) + `useVoiceAssistant`; the beta `useSession` / `SessionProvider`
  / `useAgent` (components-react 2.9.26) are optional — verify each hook against the 2.9.26 docs before use.
- `vip.state`: `room.registerTextStreamHandler("vip.state", …)` (or `useTextStream`); parse each message as one
  `VipStateEvent` (guard `JSON.parse`).
- `vip.control`: `localParticipant.sendText(JSON.stringify({type:"end_session"}), {topic: "vip.control"})`; wait for
  `session_ended` (timeout 3 s), then disconnect.
- Text mode SSE over POST: `fetchEventSource(url, {method:"POST", body, signal, onmessage, openWhenHidden: true})`
  (`@microsoft/fetch-event-source`); abort (End / new turn) via `AbortController`.
- API base: relative `/api`; `vite.config.ts` `server.proxy["/api"] = "http://localhost:8787"`.
- Face mapping in a pure function `faceParams(emotion, intensity) → {browTilt, browRaise, eyeOpen, mouthCurve, mouthOpen}`
  (unit-tested); plain SVG + CSS transitions. Large subtitles, high contrast (table demo).

## 6. Libraries (all Stage-1 libraries are installed — do not add others in Stage 1)

| Need | Use | Status |
|---|---|---|
| HTTP server | `fastify` 5.12.8, `@fastify/cors` 11.4.3 | installed |
| SSE (server) | `@fastify/sse` 0.6.2 | installed |
| Tokens, dispatch | `livekit-server-sdk` 2.20.1 | installed |
| Validation, env | `zod` 4.6.7, `dotenv` 18.0.10 (server) | installed |
| HTTP tests | `fastify.inject()` | built in |
| UI | `react` / `react-dom` 19.3.1 | installed |
| Build/dev server, proxy | `vite` 8.4.0, `@vitejs/plugin-react` 6.3.0 | installed |
| LiveKit room | `livekit-client` 2.25.0 | installed |
| Voice UI hooks/components | `@livekit/components-react` 2.9.26, `@livekit/components-styles` 1.2.0 | installed |
| SSE over POST (web) | `@microsoft/fetch-event-source` 2.0.1 | installed |
| Component tests | `jsdom` 29.1.1, `@testing-library/react` 16.3.3, `/dom` 10.4.2, `/user-event` 14.6.13 (`// @vitest-environment jsdom` per file) | installed |
| Sparklines / chips | plain SVG | stage 2 |

## 7. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype)

1. **S1.1 Server skeleton** (1 h): Fastify app factory (`buildServer(deps)` for tests), health, cases (raw repo),
   CORS, zod bodies, `ApiError`. ✔ inject tests for health + cases (no `facts`/`truth`/`rules`/`conditions` keys).
2. **S1.2 Text sessions + SSE** (1 h): create text session, turns via `@fastify/sse`, end, fake engine. ✔ `curl -N`
   shows deltas one by one; `sse.test.ts` event order equals the fixtures' order.
3. **S1.3 Web skeleton + picker** (1 h): `index.html`, `main.tsx`, `vite.config.ts` (react plugin + proxy), picker from
   `GET /api/cases` (tests with `FIXTURE_CASES`). ✔ picker lists 3 cases against the running server.
4. **S1.4 Text mode** (1 h): reducer, SSE client, transcript, input, End, end screen. ✔ full text conversation with the
   fake engine. **→ M1 (target Sat ~09:00)**
5. **S1.5 Voice token** (0.5 h): `POST /api/sessions {mode:"voice"}`. ✔ JWT payload has
   `roomConfig.agents[0].agentName === "vip-patient"` and metadata with sessionId/caseId/personaId/debug.
6. **S1.6 Face** (1 h): `faceParams`, SVG face, `patient_emotion` wiring (text mode first). ✔ face changes with emotion events.
7. **S1.7 Voice mode: connect + audio + subtitles** (1 h): token → `LiveKitRoom`, `RoomAudioRenderer`, mic toggle,
   `useTranscriptions`, agent state. ✔ spoken opener heard and subtitled with T-CM4's agent (fake engine).
8. **S1.8 Voice mode: control + state + typed input** (1 h): `vip.state` parsing, face from voice events, typed `lk.chat`,
   End via `vip.control`, raw-JSON debug toggle. ✔ spoken + typed turns with the fake-engine agent; End shows the
   end screen. **→ M3**
9. **S1.9 Real engine** (0.5 h, when T-CM2's `createEngineFactory` works): `ENGINE=real` in the server. ✔ text
   conversation with released facts in the turn log. **→ M4**

### Stage 2 (after the demo works)

- Full tutor panel: per-turn table, stage chips (`vague`, `full`, `untruth`, `corrected`) with `because`, rapport
  sparkline + affect bars, latency per turn with p50.
- End screen with final fact stages (tutor mode) and latency p50/p95.
- Reconnect; Safari check; large-font mode; two-persona quick switch; timer.

## 8. Test plan

- `server/test/api.test.ts` (`fastify.inject`): health; cases (3 cases × 2 personas, no hidden keys anywhere in the
  JSON); text session → 201; unknown persona → 400 `ApiError`; voice without env → 503; voice with dummy env → JWT
  payload check (above); `debug` absent → treated as false.
- `server/test/sse.test.ts`: open turn → `session_started`, `patient_emotion`, `patient_delta+`, `patient_done`;
  "Do you smoke?" → `patient_done.text === "Now and then."` (fake engine); `turn_debug` only with `debug:true`;
  concurrent turn → 409; first turn not `open` → 400; `end` → `{}` without debug, `{snapshot}` with debug.
- `web/test/session.test.ts` (node env): reducer over `FIXTURE_TEXT_OPEN_TURN` + `FIXTURE_TEXT_STUDENT_TURN` and
  `FIXTURE_VOICE_TURN`: deltas concatenate, `patient_done` finalises, `turn_debug` dropped when debug is off,
  `session_ended` → `ended`, error → `error` with text-mode offer.
- `web/test/patientView.test.tsx` (jsdom): renders the face without `avatarTrack`; neutral face when `emotion` is null.
- `web/test/face.test.ts`: `faceParams` for every `EmotionLabel` × intensity 0 / 0.5 / 1 stays in range; `calm` at 0 = neutral.
- `web/test/protocol.test.ts`: `vip.state` parser rejects malformed JSON without throwing.
- Optional jsdom component test: debug toggle off → no `<pre>` in the DOM.
- Manual checklist (status file): Chrome mic permission, autoplay after Start, text mode with the server only
  (no LiveKit running), debug toggle off shows no debug data (DevTools).

## 9. Acceptance criteria (Stage 1)

- `npm run check` green; `npm run build -w @vip/web` succeeds; default tests make no network calls.
- Text mode works end to end without LiveKit; voice mode works with the agent (fake and real engine).
- Face reacts to `patient_emotion`; subtitles show both speakers; End produces the end screen with the transcript.
- The patient is rendered only by `PatientView`: swapping the face for a video tile (avatar track) touches only that
  component (plus passing `avatarTrack` from the voice container).
- Nothing from `turn_debug` or snapshots is rendered or requested in student mode (`debug` false by default).
- No API key or case-file content in the bundle (`grep` `dist/` for `truth`, `sk-`).

## 10. Risks and gotchas

- `useSession` / `SessionProvider` / `useAgent` are **beta** in 2.9.26 — Stage 1 uses `LiveKitRoom` + `useVoiceAssistant`.
- Browsers block audio until a user gesture — connect only from the Start click; show "click to enable audio" if
  `RoomAudioRenderer` can't play.
- Transcriptions arrive as interim + final segments per participant; key them by segment id, not by text.
- SSE via the Vite proxy may buffer: disable compression, send `Cache-Control: no-cache`, flush per event.
- Mic and WebRTC need `localhost` or HTTPS — the demo runs on one laptop (T-CM6).
- Emotion must not leak hidden facts: the face uses only `patient_emotion` (no ids).

## 11. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM5 Stage 1 done: server (npm run dev -w @vip/server, :8787, /api/* per CONTRACTS §4, ENGINE=fake|real) + web (npm run dev -w @vip/web, :5173): picker, text + voice mode, SVG face, raw-JSON debug toggle, end screen. Known gaps: …`
