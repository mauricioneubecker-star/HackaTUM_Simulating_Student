# T-CM5 — Frontend (React + Vite)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md),
> `coordination/CONTRACTS.md` §2 and §4, `packages/shared/src/protocol.ts`.
> Branch: `t-cm5-web` · Board: `T-CM5` · Area: `ui`.

## 1. Goal

A small, robust web app where a student picks a case and persona, reads the door note, and talks
to the patient by voice (LiveKit) or by typing (text mode over SSE, works without LiveKit). A
simple 2D face shows the patient's emotion; live subtitles show both sides. Behind a **tutor
toggle** a debug panel shows what the engine did each turn. An end screen shows the transcript.
Not needed: login, polish, routing libraries.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/web/` (src, test, `index.html`, `vite.config.ts`, tsconfig, package.json deps) | everything else; the web app imports **only** `@vip/shared` types (no `@vip/engine`, no case files) |

## 3. Interfaces (consumes only; `packages/shared/src/protocol.ts`)

- HTTP: `GET /api/cases` → `CaseSummary[]`; `POST /api/sessions` (`CreateSessionRequest` → `CreateSessionResponse`); text mode `POST /api/sessions/:id/turns` (`TextTurnRequest` → SSE `TextTurnEvent`); `POST /api/sessions/:id/end` → `EndSessionResponse`; errors `ApiError`.
- LiveKit room (voice): `TOPICS.transcription` (`lk.transcription`, both speakers), `TOPICS.chat` (`lk.chat`, typed input), `TOPICS.state` (`vip.state`, JSON `VipStateEvent`), `TOPICS.control` (`vip.control`, JSON `VipControlMessage`).
- Shared view model: `VipStateEvent` (`session_started`, `patient_emotion`, `turn_debug` with `TurnDebug` + `CommitResult` + `TurnLatency` + `SessionSnapshot`, `session_ended`, `error`), `EmotionLabel`.

The browser never receives API keys; only the short-lived LiveKit token from the server.

## 4. Screens and states

```text
Picker ──Start──▶ Encounter (voice | text) ──End / session_ended──▶ End screen ──New──▶ Picker
```

**Picker.** Cases from `GET /api/cases`: door note, setting, `review` badge ("unreviewed"), persona
cards (name, age, sex; `style` only in tutor mode). Mode switch voice/text (voice disabled with a
hint if `GET /api/health` says `voice: false`). Tutor toggle (default off; remembered in
localStorage, wrapped in try/catch). Start = the user gesture that unlocks audio.

**Encounter.**
- Header: door note (always visible), timer (8 min hint), End button.
- Face (SVG, ~200 px): brows, eyes, mouth parameterised by `EmotionLabel` + intensity from `patient_emotion`; talking animation while the agent speaks (voice: `useVoiceAssistant().state === "speaking"` / audio volume; text: while deltas arrive). Neutral face before the first event.
- Subtitles / transcript: student and patient lines in order. Voice: `useTranscriptions()` (`lk.transcription`), interim patient text updates in place. Text: `patient_delta` appended, `patient_done` finalises.
- Input: voice → mic toggle, agent state (listening / thinking / speaking), `BarVisualizer` of the agent audio, typed input sent on `lk.chat` (`useChat` or `localParticipant.sendText(text, {topic: "lk.chat"})`). Text → input box + send; disabled while a turn streams.
- `RoomAudioRenderer` mounted once in voice mode.
- Tutor panel (only when the tutor toggle is on; collapsible side panel): per turn from `turn_debug` — topics, acts, released facts with stage chips (`vague`, `full`, `untruth`, `corrected`) and `because`, deflections, unheard items from `commit`; rapport sparkline + affect bars (anxiety, irritation, sadness, pain, embarrassment); latency per turn (`firstAudioMs`, `llmFirstTokenMs`, `ttsFirstAudioMs`) with p50.

**End screen.** Transcript; in tutor mode also the final fact stages from `session_ended.snapshot` (ids + stages; no hidden wording is ever sent) and latency p50/p95. "New session" button.

State machine (one reducer, `src/state/session.ts`, unit-tested):

```text
idle → loadingCases → picking → connecting → active{listening|thinking|speaking|streaming} → ending → ended
                        ▲            │ error (server down / LiveKit unreachable / agent not joining in 15 s)
                        └── error ◀──┘  (offer "switch to text mode")
```

**Student mode must never show** `turn_debug` content, persona `style`, fact ids or stages. The
session is created with `debug: tutorToggle`; when the toggle is off, the panel is not rendered and
`turn_debug` events are dropped by the reducer.

## 5. Implementation notes

- Voice connect: `POST /api/sessions {mode:"voice", debug}` → `{livekitUrl, token}` → `useSession(TokenSource.literal({ serverUrl: livekitUrl, participantToken: token }))` + `SessionProvider` (beta API in components-react 2.9.26; fallback: `LiveKitRoom` / `new Room().connect(url, token)`). Hooks to use: `useSession`, `useAgent` / `useVoiceAssistant`, `useTranscriptions`, `useChat`, `useTextStream("vip.state")` (or `room.registerTextStreamHandler`), `BarVisualizer`, `RoomAudioRenderer`. Verify each against the 2.9.26 docs before use.
- `vip.state`: parse each text-stream message as one `VipStateEvent` (guard `JSON.parse`).
- `vip.control`: `localParticipant.sendText(JSON.stringify({type:"end_session"}), {topic: "vip.control"})`; wait for `session_ended` (timeout 3 s), then disconnect.
- Text mode SSE over POST: `@microsoft/fetch-event-source` (`fetchEventSource(url, {method:"POST", body, onmessage})`) or `eventsource-parser` over `fetch` streams. Abort (End / new turn) via `AbortController`.
- API base: relative `/api`; `vite.config.ts` `server.proxy["/api"] = "http://localhost:8787"` (no CORS needed in dev).
- Face mapping in a pure function `faceParams(emotion, intensity) → {browTilt, browRaise, eyeOpen, mouthCurve, mouthOpen}` (unit-tested); render with plain SVG + CSS transitions.
- Styling: `@livekit/components-styles` for LiveKit widgets, plain CSS for the rest. Readable at a table demo (large subtitles, high contrast).

## 6. Libraries (check for a library before writing new code)

| Need | Use | Status |
|---|---|---|
| UI | `react` / `react-dom` 19.3.1 | installed |
| Build/dev server, proxy | `vite` 8.4.0, `@vitejs/plugin-react` 6.3.0 | installed |
| LiveKit room | `livekit-client` 2.25.0 (`TokenSource`, `Room`, text streams) | installed |
| Voice UI hooks/components | `@livekit/components-react` 2.9.26, `@livekit/components-styles` 1.2.0 | installed |
| SSE over POST | `@microsoft/fetch-event-source` 2.0.x (stable, old) or `eventsource-parser` 3.x (maintained) | to add |
| Sparkline / bars | plain SVG (a few lines); a chart lib only if clearly needed | — |
| Tests | vitest 5.1.2 (node env for reducers/pure functions); component tests need `jsdom` + `@testing-library/react` | to add only if used |

## 7. Plan with checkpoints (each ≤ ~1–2 h, push at each)

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

1. **Skeleton** (1 h): `index.html`, `main.tsx`, `vite.config.ts` (react plugin + proxy), picker from `GET /api/cases`. ✔ picker lists 3 cases against the server with `ENGINE=fake` (or a mocked fetch if T-CM4 isn't up yet).
2. **Text mode** (1.5 h): session reducer, SSE client, transcript, input, end screen. ✔ full text conversation with the fake engine. **→ M1**
3. **Face + emotion** (1 h): `faceParams`, SVG face, `patient_emotion` wiring (text mode first). ✔ face changes with emotion events.
4. **Voice mode** (2 h): connect with token, audio, mic, subtitles, agent state, typed input over `lk.chat`, end via `vip.control`. ✔ spoken conversation with the fake engine agent. **→ M3**
5. **Tutor panel** (1.5 h): turn table, stage chips, rapport/affect sparkline, latency. ✔ shows releases per turn; hidden in student mode.
6. **Demo hardening** (1 h): error states + "switch to text", reconnect, large-font mode, two-persona quick switch for the pitch. **→ M5**

## 8. Test plan

- `test/session.test.ts` (node env): reducer transitions for text and voice paths; `turn_debug` dropped when tutor off; `session_ended` → `ended`; error → `error` with text-mode offer.
- `test/sse.test.ts`: event reducer over a recorded `TextTurnEvent` sequence (fixture JSON captured from the fake-engine server): deltas concatenate, `patient_done` finalises, `state` events dispatched.
- `test/face.test.ts`: `faceParams` for every `EmotionLabel` × intensity 0 / 0.5 / 1 stays in range; `calm` at 0 = neutral.
- `test/protocol.test.ts`: parsers for `vip.state` messages reject malformed JSON without throwing.
- Manual checklist (status file): Chrome + Safari mic permission, autoplay after Start, text mode with the server only (no LiveKit running), tutor toggle off shows no debug data (DevTools: panel not in DOM).

## 9. Acceptance criteria

- `npm run check` green; `npm run build -w @vip/web` succeeds.
- Text mode works end to end without LiveKit; voice mode works with the agent (fake and real engine).
- Face reacts to `patient_emotion`; subtitles show both speakers; End produces the end screen with the transcript.
- Tutor panel shows per-turn releases, rapport/affect trend and latency; nothing of it is rendered in student mode.
- No API key or case file content in the bundle (`grep` the `dist/` output for `truth`, `sk-`).

## 10. Risks and gotchas

- `useSession` / `SessionProvider` / `useAgent` are **beta** in 2.9.26; if they misbehave, fall back to `LiveKitRoom` + `useVoiceAssistant`.
- Browsers block audio until a user gesture — connect only from the Start click; show "click to enable audio" if `RoomAudioRenderer` can't play.
- Transcriptions arrive as interim + final segments per participant; key them by segment id, not by text.
- `lk.chat` typed input: the agent treats it as a user turn (T-CM4 enables room text input). Show it in the transcript yourself if it isn't echoed on `lk.transcription`.
- SSE via the Vite proxy may buffer if the server compresses; T-CM4 disables it — tell them if deltas arrive in one chunk.
- Mic and WebRTC need `localhost` or HTTPS; for a phone/tablet demo use LiveKit Cloud + an HTTPS tunnel (open question README §9).
- Emotion must not leak hidden facts: the face uses only `patient_emotion` (no ids). Don't show fact ids/stages outside tutor mode.

## 11. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM5 done: web app (npm run dev -w @vip/web, :5173, proxy /api → :8787): picker, text + voice mode, 2D face from patient_emotion, tutor panel (turn_debug), end screen. Known gaps: …`
