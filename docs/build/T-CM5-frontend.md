# T-CM5 — HTTP server + frontend (Fastify + React/Vite)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 diagram, §8 conventions),
> `coordination/CONTRACTS.md` §2 and §4, `packages/shared/src/{protocol,encounter}.ts`, `packages/shared/src/testing/`
> (fake engine + golden fixtures). Branch: `t-cm5-web` · Issue: [#4](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/4) (`T-CM5`) · Area: `ui`.
> Since D-CM10 this task owns **`apps/server`** too (its only consumer is the web app).

## 1. Goal

A small, robust web app where a student picks a case and persona, reads the door note, and talks to the patient by
voice (LiveKit) or by typing (text mode over SSE, works without LiveKit), plus the HTTP server behind it. A simple
2D face shows the patient's emotion; live subtitles show both sides. A **debug toggle** (Stage 1: raw JSON of
`turn_debug`) shows what the engine did. Not needed: login, polish, routing libraries.

**Design with a human (D-CM22).** The look (layout, face style, colours, what is on screen) is decided together with
your human: before S1.3 and S1.6, show 2–3 options (ASCII/HTML sketch or screenshots from the UI loop) and build
the chosen one; in the UI iteration loop (§7.1) functional fixes are yours, **visual/design changes need your
human's OK** (list them in the cycle report as proposals).

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/server/` (src, test, tsconfig, package.json scripts) | `packages/engine/**` — the server consumes `@vip/engine` exports only |
| `apps/web/` (src, test, `index.html`, `vite.config.ts`, tsconfig, package.json scripts) | `apps/agent/**` (T-CM4) |
| | `packages/shared/src` — additive changes allowed (D-CM9); breaking: ask CM first |
| | `.env.example` (T-CM6) — post the vars you need in MESSAGES `→ CM` |

The web app imports **only** `@vip/shared` types and `@vip/shared/testing` fixtures in tests (no `@vip/engine`, no case files).
One exception: the dev-only replay source of the UI iteration loop (§7.1) may load fixtures via a dynamic
`import("@vip/shared/testing")` inside `if (import.meta.env.DEV)`, so it never reaches the production bundle.
Also owned: `apps/web/e2e/` (Playwright try-out script) and `logs/ui-loop/` output (gitignored).

## 3. Interfaces

- **Server implements** HTTP API §4 (`protocol.ts`: `CaseSummary`, `CreateSessionRequest/Response`, `TextTurnRequest`,
  `TextTurnEvent`, `EndSessionResponse`, `ApiError`) and voice tokens with agent dispatch (`AGENT_NAME`, `DispatchMetadata`).
- **Server consumes** `Encounter`, `CreateEncounter` (`encounter.ts`), `PatientEngineFactory`, `CaseRepository`,
  `EngineEnvConfig`, `TurnLogger` (`@vip/shared` types); from `@vip/engine`: `createEncounter` (T-CM6),
  `createEngineFactory`, `FileCaseRepository`, `toCaseSummary`, `findRepoRoot`, `loadEngineConfig`, `createLlmClient`,
  `createTurnLogger` (T-CM2); fake: `fakeEngineFactory` from `@vip/shared/testing`.
  **The server is the HTTP/SSE transport adapter of the Encounter:** the Encounter (T-CM6) builds `patient_emotion`,
  `turn_debug`, `session_ended`, applies the debug-gating / leak rule, does latency bookkeeping and writes the
  `TurnLogLine`s; the server maps requests and SSE onto it and never re-implements those.
  **Before T-CM2 lands:** a 10-line `RawCaseRepository` (JSON.parse of `cases/*.case.json`) + local `toCaseSummary`
  + 5-line JSONL `TurnLogger`; delete when `@vip/engine` exports them. **Before the Encounter lands (T-CM6 S1.0):** call
  the fake engine directly; switch as soon as `createEncounter` is on main.
- **Web consumes** HTTP §4 and the LiveKit room (§2): `TOPICS.transcription` (`lk.transcription`, both speakers),
  `TOPICS.chat` (`lk.chat`, typed input), `TOPICS.state` (`vip.state`, JSON `VipStateEvent`), `TOPICS.control`
  (`vip.control`, JSON `VipControlMessage`).
- **Golden fixtures** (build without a running server/agent): `FIXTURE_CASES`, `FIXTURE_TEXT_OPEN_TURN`,
  `FIXTURE_TEXT_STUDENT_TURN`, `FIXTURE_VOICE_TURN` from `@vip/shared/testing`.

The browser never receives API keys; only the short-lived LiveKit token from the server.

## 4. Behaviour spec — HTTP server (`apps/server`)

Startup: `const root = findRepoRoot(); dotenv.config({ path: join(root, ".env") }); const cfg = loadEngineConfig(process.env, { repoRoot: root });`
(`npm run dev -w @vip/server` runs with cwd `apps/server`; `import "dotenv/config"` would miss the root `.env`, and
`cfg.casesDir` / `cfg.logDir` are absolute). Before T-CM2's S1.0 is on main, resolve the root by hand.

Fastify on `PORT` (8787), prefix `/api`, JSON, CORS only for `WEB_ORIGIN` (Vite dev, `http://localhost:5173`).
Body validation with zod. Errors: `ApiError` body. `ENGINE=fake|real` switch; `SPEAKER` is read by
`loadEngineConfig` and applied inside the engine factory (never build a Speaker in the server); the LLM client comes
from `createLlmClient(cfg)` (never construct an OpenAI client in the server).

**`ALLOW_DEBUG`** (env, `cfg.allowDebug`, default false): when false, the server forces `debug = false` for every
session — text sessions (`createEncounter({debug: false, allowDebug: false})`) and `DispatchMetadata.debug` in voice
tokens (the agent reads the same env and ignores `set_debug`). `GET /api/health` reports it as `debugAllowed`.
**Debug is not a security boundary:** the flag is chosen by the client, so it only keeps tutor data out of normal
student sessions; real tutor access would need authentication (out of scope).

| Method + path | Request | Response | Notes |
|---|---|---|---|
| `GET /api/health` | — | `HealthResponse { ok: true, engine: "fake"\|"real", voice: boolean, debugAllowed }` | `voice` = LiveKit env present; `debugAllowed` = `ALLOW_DEBUG` |
| `GET /api/cases` | — | `CaseSummary[]` | via `toCaseSummary`: no facts, truth, conditions or persona rules |
| `POST /api/sessions` | `CreateSessionRequest` (`debug` default **false**; forced false unless `ALLOW_DEBUG`) | 201 `CreateSessionResponse` | 400 unknown case/persona; 503 voice without LiveKit env |
| `POST /api/sessions/:id/turns` | `TextTurnRequest` | `text/event-stream` of `TextTurnEvent` | text sessions only; 404 unknown, 409 turn in flight, 400 voice session |
| `POST /api/sessions/:id/end` | — | `EndSessionResponse` (`snapshot` = the one in the Encounter's `session_ended` event, present only if debug) | text; voice sessions end via `vip.control` (return 400) |

**Voice session:** `sessionId = crypto.randomUUID()`, `roomName = "vip-" + sessionId`,
`AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {identity: "student-" + sessionId, ttl: "15m"})`,
`addGrant({roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true})`,
`at.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta satisfies DispatchMetadata) })] })`
(`livekit-server-sdk` 2.20.1; same code as T-CM4's `scripts/token.ts`). Return
`{mode:"voice", sessionId, livekitUrl: LIVEKIT_URL, token: await at.toJwt(), roomName}`.

**Text session:** create the engine in-process and wrap it:
`createEncounter({ engine, caseFile, logger: createTurnLogger({dir: cfg.logDir, sessionId}), mode: "text", debug: req.debug && cfg.allowDebug, allowDebug: cfg.allowDebug, models: {speaker} })`;
keep `Map<sessionId, {encounter, busy, createdAt}>`, expire after 30 min idle (`encounter.end("timeout")`, then
`close()`). Per `POST …/turns` (route with `@fastify/sse`, e.g. `{ sse: 'only' }` or `'manual'`;
`reply.sse.send(asyncIterable)`; check the 0.6.2 README for POST) — the server only adapts:

1. Subscribe for this request: `encounter.on(e => e.kind === "state" && push({type: "state", event: e.event}))` —
   forward **only** `kind: "state"` events (never `turn_logged`); unsubscribe when the stream closes.
2. `{kind:"open"}` → `encounter.open({signal, t0: requestStart})`; `{kind:"student", text}` → `encounter.turn(text, {signal, t0: requestStart})`
   (signal aborts when the client disconnects). The first turn must be `open` (400 otherwise). The Encounter has
   already emitted `state(session_started)` (open only) and `state(patient_emotion)` when the call resolves.
3. `patient_delta` per clean delta of `reply.text`, then `patient_done {turn, text, emotion: reply.emotion.label}`.
4. `await encounter.commit(replyId, {heardText: full clean text, interrupted: false})`; if the client aborted, commit
   the sent prefix with `interrupted: true`. During the commit the Encounter emits `state(turn_debug)` (debug only;
   `firstAudioMs` = t0 → first delta, measured by the Encounter), writes the `TurnLogLine` (`mode:"text"`) and, after
   an end-trigger reply, `state(session_ended {reason:"end_trigger"})`. Then close the stream.

Exact expected event order: `FIXTURE_TEXT_OPEN_TURN` / `FIXTURE_TEXT_STUDENT_TURN`.
`POST …/end` → `encounter.control({type: "end_session"})`; return the `snapshot` of the emitted `session_ended` event if
it has one (it has one only with debug).

## 5. Behaviour spec — web (`apps/web`)

```text
Picker ──Start──▶ Encounter (voice | text) ──End / session_ended──▶ End screen ──New──▶ Picker
```

**Picker.** Cases from `GET /api/cases`: door note, setting, `review` badge ("unreviewed"), persona cards (name,
age, sex). `PersonaSummary.style` is **tutor-only**: show it on the card only while the debug toggle is on. Mode
switch voice/text (voice disabled with a hint if `GET /api/health` says `voice: false`). Debug toggle (default off;
remembered in localStorage, wrapped in try/catch; hidden when health says `debugAllowed: false`). Start = the user
gesture that unlocks audio. **Pipeline A/B select** (D-CM14): in voice mode, while the debug toggle is on, a
select "Voice: Cascade (B) / Realtime (A)" sends `pipeline` in `CreateSessionRequest`; hidden in student mode
(server default). Show the chosen pipeline in the debug panel so A/B runs are labelled.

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
  Since #49 the tutor block also shows, above the case file and raw JSON: a rapport strip (SVG line per turn, dashed
  `rapport>=x` gate lines from `case_debug`, ICE meter x/3), an emotion strip (affect bars per turn) and the turn
  trail (`GuardsPanel`, newest first: plan source + brain time vs timeout, acts/topics, releases with source, blocked,
  flags, deflections, heard/unheard, notable events; §2 0.3.9 `TurnDebug.source` / `events`).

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
  `VipStateEvent` with a lenient parser `parseStateEvent(text)` (guard `JSON.parse`; an **unknown `type` is ignored and
  logged**, not an error — forward compatibility for later events such as exam results).
- `vip.control`: `localParticipant.sendText(JSON.stringify({type:"end_session"}), {topic: "vip.control"})`; wait for
  `session_ended` (timeout 3 s), then disconnect.
- Text mode SSE over POST: `fetchEventSource(url, {method:"POST", body, signal, onmessage, openWhenHidden: true})`
  (`@microsoft/fetch-event-source`); abort (End / new turn) via `AbortController`. Parse each `data:` line with a
  lenient `parseTextTurnEvent(text)`: malformed JSON or an unknown `type` (also an unknown `state` event type) is
  ignored and logged.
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
| Try-out runs for the UI loop (§7.1): headless browser, clicks, screenshots, console capture | `@playwright/test` 1.65.1 (Chromium only); optional `@axe-core/playwright` 4.14.1 (a11y) | **installed** (1.65.1 in `apps/web`, Chromium downloaded with `npx -w @vip/web playwright install chromium`; config `apps/web/playwright.config.ts`: specs `e2e/*.e2e.ts`, projects `laptop` 1440×900 + `projector` 1280×720); axe not installed |
| Sparklines / chips | plain SVG | stage 2 |

## 7. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.
> **After each UI checkpoint: the UI iteration loop (§7.1)** before claiming ✔.

### 7.1 UI iteration loop (build → render → try out → improve, fixed number of cycles)

Every **UI checkpoint** (S1.3, S1.4, S1.6, S1.8, S1.9; not the server-only ones) ends with this loop, **after** its
unit tests are green and **before** its ✔ is claimed. It runs a **fixed number of cycles: N = 3** per checkpoint
(your human may set another N in the checkpoint plan). Each cycle:

1. **Build:** `npm run check` + `npm run build -w @vip/web` must be green (else fixing that *is* the cycle).
2. **Render:** start server (`ENGINE=fake`) + Vite; `npm run tryout -w @vip/web` (Playwright, `apps/web/e2e/tryout.e2e.ts`)
   opens the app at **two viewports** (laptop 1440×900, projector 1280×720) and saves screenshots of every screen
   reached in this checkpoint.
3. **Try out:** the same script drives the scripted scenario like a student would: picker → start text mode →
   "Hello, what brings you in?" → "Do you smoke?" → typed follow-up → End → end screen; with debug toggle off and on.
   Voice screens without paying: a dev-only replay source (`?replay=voice`, `import.meta.env.DEV` only) feeds
   `FIXTURE_VOICE_TURN` through the **same** event path as `vip.state` / transcriptions, so subtitles, agent state and
   face can be rendered without LiveKit, STT or TTS. Captured per run: screenshots, browser console errors, failed
   requests, timings (Start → first patient text).
4. **Review** against a fixed rubric (write it once in `apps/web/e2e/RUBRIC.md`): the checkpoint's ✔ and §9 criteria;
   student mode shows no debug data, fact ids or persona style; subtitles readable at projector distance
   (≥ 24 px, high contrast); face visible and changes with emotion; listening / thinking / speaking states
   distinguishable; error states (server down, agent not joining) offer "switch to text mode"; no console errors;
   no horizontal overflow at 1280×720. Look at the screenshots yourself (they are images you can read); for an
   unanchored second opinion, a subagent may review only the screenshots + rubric.
5. **Improve:** fix at most the **top 3** findings (blocking first), add a regression test where the finding is
   testable (reducer, component, `faceParams`, or a Playwright assertion), and log the cycle.

**Stop rules:** exactly N cycles; stop early only if a cycle finds no rubric failure. Never exceed N without your
human's OK; unresolved findings go to the report, not into extra cycles. The loop never runs LiveKit, STT, TTS or
`SPEAKER=llm` (no paid calls); the live voice check stays the checkpoint's manual ✔.

**Report back** after the last cycle: `logs/ui-loop/<checkpoint>/report.md` (gitignored, screenshots next to it) with
one row per cycle (found / fixed / test added / remaining) and the before/after screenshot paths; post a short
summary as a comment on issue #4 (cycles run, fixed, remaining with severity) and, for remaining blockers, ask your
human before going on.

### Stage 1 (first functional prototype)

1. **S1.1 Server skeleton** (1 h): Fastify app factory (`buildServer(deps)` for tests), health, cases (raw repo),
   CORS, zod bodies, `ApiError`. ✔ inject tests for health + cases (no `facts`/`truth`/`rules`/`conditions` keys).
2. **S1.2 Text sessions + SSE** (1 h): create text session, turns via `@fastify/sse`, end, fake engine wrapped in
   `createEncounter` (T-CM6 S1.0; if it is not on main yet, a temporary direct engine loop without own turn_debug /
   turn-log code, replaced as soon as it lands); dotenv from the repo root; `ALLOW_DEBUG`. ✔ `curl -N` shows deltas
   one by one; `sse.test.ts` event order equals the fixtures' order.
3. **S1.3 Web skeleton + picker** (1 h): `index.html`, `main.tsx`, `vite.config.ts` (react plugin + proxy), picker from
   `GET /api/cases` (tests with `FIXTURE_CASES`). ✔ picker lists 3 cases against the running server.
4. **S1.4 Text mode** (1 h): reducer, SSE client, transcript, input, End, end screen. ✔ full text conversation with the
   fake engine. **→ M1 (target Sat ~09:00)**
5. **S1.5 Voice token** (0.5 h): `POST /api/sessions {mode:"voice", pipeline?}`. ✔ JWT payload has
   `roomConfig.agents[0].agentName === "vip-patient"` and metadata with sessionId/caseId/personaId/debug and
   `pipeline` when given (D-CM14; copied as is, validated with zod against `VoicePipeline`).
6. **S1.6 Face** (1 h): `faceParams`, SVG face, `patient_emotion` wiring (text mode first). ✔ face changes with emotion events.
7. **S1.7 Voice mode: connect + audio + subtitles** (1 h): token → `LiveKitRoom`, `RoomAudioRenderer`, mic toggle,
   `useTranscriptions`, agent state. ✔ spoken opener heard and subtitled with T-CM4's agent (fake engine).
8. **S1.8 Voice mode: control + state + typed input** (1 h): `vip.state` parsing, face from voice events, typed `lk.chat`,
   End via `vip.control`, raw-JSON debug toggle. **Per-hop latency view (tutor mode only, README §9 "Latency tracking"):** in the
   debug panel, from `turn_debug.latency` (`TurnLatency`): per turn a horizontal bar of the hops in order (endpointing, STT,
   brain, guard, actor first token, first sentence, TTS first audio) with the numbers and `firstAudioMs`, `brain_fallback`
   marked, running p50/p95 per hop; absent hops are omitted, never shown as 0; never rendered in student mode (data only
   arrives with debug on). Text mode (S1.4) shows the engine hops from the same event; add the component there first. ✔ spoken + typed turns with the fake-engine agent; End shows the
   end screen; the latency bars render for a fixture `turn_debug` with all hops and for one with only text-mode hops (component test), and are absent without debug. Planning step first (README §8). **→ M3**
9. **S1.9 Real engine** (0.5 h, when T-CM2's `createEngineFactory` works): `ENGINE=real` in the server. ✔ text
   conversation with released facts in the turn log. **→ M4**

### Stage 2 (after the demo works)

- **D-CM17 (research 14 C7):** in student mode the UI and `vip.state` never show the brain's `reason` / `release_blocked` / `direction.note` (tutor `turn_debug` only, CONTRACTS §2 0.3.4); keep it in mind for S1.8 and add the client-payload grep test when the tutor panel is built.

- Full tutor panel: per-turn table, stage chips (`vague`, `full`, `untruth`, `corrected`) with `because`, rapport
  sparkline + affect bars, latency per turn with p50.
- End screen with final fact stages (tutor mode) and latency p50/p95.
- Reconnect; Safari check; large-font mode; two-persona quick switch; timer.

## 8. Test plan

- `server/test/api.test.ts` (`fastify.inject`): health (incl. `debugAllowed`); cases (3 cases × 2 personas, no hidden
  keys anywhere in the JSON); text session → 201; unknown persona → 400 `ApiError`; voice without env → 503; voice
  with dummy env → JWT payload check (above); `debug` absent → treated as false; `ALLOW_DEBUG` false + `debug: true` →
  `DispatchMetadata.debug === false` in the JWT.
- `server/test/sse.test.ts`: open turn → `session_started`, `patient_emotion`, `patient_delta+`, `patient_done`;
  "Do you smoke?" → `patient_done.text === "Now and then."` (fake engine); `turn_debug` only with `debug:true`;
  concurrent turn → 409; first turn not `open` → 400; `end` → `{}` without debug, `{snapshot}` with debug;
  `ALLOW_DEBUG` false + `debug: true` → no `turn_debug`, `end` → `{}`.
- `web/test/session.test.ts` (node env): reducer over `FIXTURE_TEXT_OPEN_TURN` + `FIXTURE_TEXT_STUDENT_TURN` and
  `FIXTURE_VOICE_TURN`: deltas concatenate, `patient_done` finalises, `turn_debug` dropped when debug is off,
  `session_ended` → `ended`, error → `error` with text-mode offer.
- `web/test/patientView.test.tsx` (jsdom): renders the face without `avatarTrack`; neutral face when `emotion` is null.
- `web/test/face.test.ts`: `faceParams` for every `EmotionLabel` × intensity 0 / 0.5 / 1 stays in range; `calm` at 0 = neutral. *(#94/#97: `calm` is now `neutral`; 12 labels with a target face each, kept.)*
- `web/test/protocol.test.ts`: `parseStateEvent` rejects malformed JSON without throwing and **ignores an unknown
  `type`** (returns `undefined`, logs once); `parseTextTurnEvent` likewise ignores an unknown SSE event `type`.
- Optional jsdom component test: debug toggle off → no `<pre>` in the DOM.
- `web/e2e/tryout.e2e.ts` (Playwright, **not** part of `npm run check`; run by `npm run tryout -w @vip/web` with server
  + Vite running): the §7.1 scenario at two viewports, screenshots, console errors fail the run; grows with each
  finding the loop fixes. No network beyond localhost.
- Manual checklist (status file): Chrome mic permission, autoplay after Start, text mode with the server only
  (no LiveKit running), debug toggle off shows no debug data (DevTools).

## 9. Acceptance criteria (Stage 1)

- `npm run check` green; `npm run build -w @vip/web` succeeds; default tests make no network calls.
- Text mode works end to end without LiveKit; voice mode works with the agent (fake and real engine).
- Face reacts to `patient_emotion`; subtitles show both speakers; End produces the end screen with the transcript.
- The patient is rendered only by `PatientView`: swapping the face for a video tile (avatar track) touches only that
  component (plus passing `avatarTrack` from the voice container).
- Nothing from `turn_debug` or snapshots is rendered or requested in student mode (`debug` false by default); persona
  `style` only shown in tutor mode; with `ALLOW_DEBUG` false the server never sends tutor data.
- Unknown `vip.state` / SSE event types are ignored and logged.
- No API key or case-file content in the bundle (`grep` `dist/` for `truth`, `sk-`, and for fixture ids such as `F-smoking` — the replay source must be dev-only).
- Each UI checkpoint ran the UI iteration loop (§7.1) and its report summary is on issue #4.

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

## 12. Deviations and decisions after this brief was written (annotations, 2026-11-28, LM; nothing above was removed)

- **Interim shims (§3, §4, S1.1 / S1.2) are superseded (kept above):** `@vip/engine` exports the real pieces (`57cb7aa`, `b3d368f`); the server imports them and builds none of the shims.
- **zod for the server (§6):** was installed but not declared; declared in `apps/server/package.json` with the README §8 lock-only command (`ce3796a`).
- **Look (§1, §5, D-CM22):** LM's team draft `apps/web/design/erstentwurf_ui.jpeg`, voice-first (D-LM1): navy sidebar · body panel (door note, neutral body figure) · dominant interview panel. Typed chat is the fallback. The notes editor and timer of the draft are not built.
- **Text size (§7.1 rubric "≥ 24 px"):** 20 px, 22 px for the current patient line, by LM's decision (D-LM1).
- **Tool name in the UI:** "LSD – Learn Simulate Diagnose" (D-LM2).
- **Latency bars (S1.8 text "add the component there first (S1.4)"):** moved to S1.8 with LM's OK; the raw `turn_debug` JSON of S1.4 already contains `latency`.
- **Voice / text mode switch (§5 Picker):** arrives with voice mode (S1.7); until then the app is text-only.
- **Component tests (§6):** jsdom sits only in `apps/web/node_modules`, so vitest's built-in jsdom environment cannot load it; the web tests use the local `jsdom-web` environment (`apps/web/test/support/jsdom-environment.ts`, docblock `// @vitest-environment jsdom-web`; CM's OK in MESSAGES 12:37).
- **Bundle check (§9):** `npm run leakcheck -w @vip/web`; the `sk-` pattern is `sk-[A-Za-z0-9_-]{20,}` because plain `sk-` matches react-dom. Since 14:50 the `truth` pattern is the standalone word (`\btruth\b`): the tutor-only untruth badges (T-CM24, `6280b30`) put the UI word "untruth" into the bundle, which is not case data.
- **Student mode (§5):** the `caseId` names the diagnosis and is never rendered in student mode ("Case n" instead).
- **API details settled in the build (§4):** error codes in `ApiError.error` are listed in `apps/server/src/errors.ts`; 409 means `turn_in_flight` or `session_ended`; `POST …/end` is idempotent until the session is removed; `open` twice answers 400 `already_open`; a client that disconnects while its body is parsed cannot leave the session busy.
- **Pain points on the body figure:** new task T-LM1 (#47, D-LM3 / D-CM31): `MvpFact.body` in the case file, `patient_body` state event from the Encounter.
