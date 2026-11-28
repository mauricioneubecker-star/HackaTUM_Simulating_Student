# T-CM4 — Voice agent (LiveKit Agents worker)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 diagram, §8 conventions),
> `coordination/CONTRACTS.md` §2, §3, §5, `packages/shared/src/{protocol,runtime,turnlog}.ts`,
> `packages/shared/src/testing/` (fake engine, fixtures). Branch: `t-cm4-voice` · Board: `T-CM4` · Area: `voice`.
> Since D-CM10 the HTTP server is **T-CM5**; this task is the LiveKit agent only.

## 1. Goal

Run the patient engine behind a **LiveKit Agents (Node) worker**: mic → OpenAI STT → engine → OpenAI TTS with
per-reply emotion `instructions`, persona turn timing, latency per turn. **Prove the risky path first**: the first
checkpoint is a thin voice slice that works with a local LiveKit server, a token from a small script and the fake
engine — no server, no web app needed. Then T-CM5's page plugs in, and `ENGINE=real` + `SPEAKER=template` as soon
as T-CM2's engine works.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/agent/` (src, scripts, test, tsconfig, package.json scripts) | `packages/engine/**` (T-CM2/T-CM3) — consume `@vip/engine` exports only |
| | `apps/server/**`, `apps/web/**` (T-CM5) |
| | `packages/shared/src` — additive changes allowed (D-CM9: patch bump + changelog + `→ CM`); breaking: ask CM first |
| | `.env.example` (T-CM6) — post the vars you need in MESSAGES `→ CM` |

## 3. Interfaces

**Consumes:** `PatientEngineFactory`, `PatientEngine`, `PatientReply`, `ReplyResult`, `SpokenReport`, `CommitResult`,
`CaseRepository`, `EngineConfig`, `SpeakerMode` (`runtime.ts`); `TurnLogger`, `CreateTurnLogger`, `BuildTurnLogLine`
(`turnlog.ts`); from `@vip/engine` (T-CM2): `createEngineFactory`, `FileCaseRepository`, `loadEngineConfig`,
`createTurnLogger`, `buildTurnLogLine`, `createOpenAiLlmClient` (T-CM3); fake: `fakeEngineFactory` from `@vip/shared/testing`.
All engine signatures are typed in `@vip/shared` (`CreateEngineFactory`, `LoadEngineConfig`, …), so you can code
against them before `@vip/engine` exists.

**Implements:** room protocol sender side (`AGENT_NAME`, `DispatchMetadata`, `TOPICS`, `VipStateEvent`, `TurnDebug`,
`TurnLatency`), receiver of `VipControlMessage`, turn-log writing (`TurnLogLine`, `mode: "voice"`).

**Before T-CM2 lands:** load cases with a 10-line `RawCaseRepository` (JSON.parse of `cases/*.case.json`, no
validation) behind `CaseRepository`; write turn logs with a 5-line `TurnLogger` (append `JSON.stringify(line)`);
delete both when `@vip/engine` exports the real ones.

## 4. Behaviour spec

### 4.1 Token script (slice only; the real token comes from T-CM5's server)

`apps/agent/scripts/token.ts` (~15 lines, `npm run token -w @vip/agent -- --case <id> --persona <P-id> [--debug]`, `tsx`):
`new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {identity: "student-" + sessionId, ttl: "15m"})`,
`addGrant({roomJoin: true, room: "vip-" + sessionId, canPublish: true, canSubscribe: true, canPublishData: true})`,
`at.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta satisfies DispatchMetadata) })] })`;
print `LIVEKIT_URL` and `await at.toJwt()`. `livekit-server-sdk` 2.20.1 is already in the tree (apps/server);
declare it in `apps/agent/package.json` with the add-dependency command in README §8 (lockfile gets only a
workspace entry). T-CM5's server uses the same code — copy it into a shared helper only if both need it.

Join with the **LiveKit Agents Playground** (https://agents-playground.livekit.io → manual URL + token). If the
browser refuses `ws://localhost:7880` from the https page, use a minimal page `apps/agent/scripts/slice.html`
(livekit-client from the `node_modules` build or a CDN: connect, enable mic, attach remote audio; ~40 lines) served
with `npx vite apps/agent/scripts`.

### 4.2 Worker (`apps/agent/src/main.ts`)

Entry: `defineAgent({ prewarm, entry })` + `cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }))`
(`WorkerOptions` is an alias of `ServerOptions` in 1.11). `agentName` set ⇒ explicit dispatch only (the token dispatches it).

`prewarm`: load Silero VAD (`silero.VAD.load()`) into `proc.userData`.

`entry(ctx)`:

1. `await ctx.connect()`; parse `ctx.job.metadata` with zod as `DispatchMetadata`.
2. Load the case, create the engine (`ENGINE=fake|real`; real: `createEngineFactory()`, LLM client from T-CM3,
   config from `loadEngineConfig(process.env)` — `SPEAKER` selects the Speaker inside the factory, never here).
3. `new voice.AgentSession({ vad, stt: new openai.STT({ model: STT_MODEL, language: "en" }), llm: <placeholder>, tts: new openai.TTS({ model: TTS_MODEL, voice: profile.voice.ttsVoice as TTSVoices }), turnHandling })` — see 4.4.
4. `session.start({ agent: new PatientAgent(engine, …), room: ctx.room })` (room text input stays on: `lk.chat`).
5. `ctx.room.registerTextStreamHandler(TOPICS.control, …)`; publish `session_started`.

### 4.3 Hook mapping (`class PatientAgent extends voice.Agent`, verified in `@livekit/agents` 1.11 `dist/voice/agent.d.ts`)

**The engine is called only in `llmNode`.** Typed `lk.chat` input goes through LiveKit's
`DEFAULT_TEXT_INPUT_CALLBACK` (`dist/voice/room_io/room_io.js`): `sess.interrupt(); sess.generateReply({userInput})`
— this never calls `onUserTurnCompleted`. Both spoken and typed input end up as the last user message in
`chatCtx`, so reading it in `llmNode` is one path for both.

| LiveKit hook / event | Engine call | Notes |
|---|---|---|
| `onEnter()` | — | `this.session.generateReply()` → `llmNode` opens the encounter |
| `llmNode(chatCtx, toolCtx, modelSettings)` | first call: `engine.open(signal)`; later: last user `ChatMessage` in `chatCtx.items` whose `id` ≠ last handled id → `engine.respond(msg.textContent, {signal, studentInterrupted})`; nothing new / empty text → return `null` | `studentInterrupted` = the assistant message before it has `interrupted: true`. Set `this.current = reply`, publish `patient_emotion` (from `reply.plan.affect`) **before** returning `ReadableStream.from(reply.text)`; the stream's `cancel()` aborts the reply's `AbortController`. Put the "which call?" decision in a pure helper `pickEngineCall(items, handledId, opened)` (unit-tested) |
| `onUserTurnCompleted` | — | not used for the engine (would miss `lk.chat`) |
| `ttsNode(text, modelSettings)` | uses `this.current.tts` | `new openai.TTS({model, voice: tts.voice as TTSVoices, speed, instructions})` per reply (cache by voice+instructions+speed); wrap in `tts.StreamAdapter` with a sentence tokenizer, mirror `Agent.default.ttsNode` (`dist/voice/agent.js` ≈ l. 422). Text is already clean — strip nothing |
| `transcriptionNode` | default | patient transcript on `lk.transcription` is the clean text |
| `conversation_item_added` (role assistant) | `engine.commit(current.replyId, {heardText: item.textContent, interrupted: item.interrupted})` | then `TurnLogLine` + `turn_debug` (if debug); if `plan.end` → `session_ended {reason:"end_trigger"}` |
| `user_state_changed` speaking → listening | — | t0 of `firstAudioMs` (typed input: t0 = `llmNode` start) |
| `agent_state_changed` → speaking | — | first audio → `firstAudioMs = now − t0`; log it every turn |
| `metrics_collected` | — | EOU delay → `sttMs`; TTS `ttfb` → `ttsFirstAudioMs`; LLM timings come from `ReplyResult.timings` |
| `agent_false_interruption`, `error`, `close` | — | log; `error` → `vip.state error`; `close` → `session_ended` |
| `vip.control {end_session}` | `engine.snapshot()` (debug only) | `session_ended {reason:"user", snapshot?}` — **snapshot only if debug** (CONTRACTS §2 0.3); then `session.close()` |
| `vip.control {set_debug}` | — | toggle `turn_debug` sending |

**Audio-output rule (avatar-ready, README §9):** patient audio goes only through the `AgentSession`'s standard audio
output (`session.output.audio`, fed by `ttsNode`). Never publish a custom audio track or write audio around the
session. Then a live avatar (LiveKit `AvatarSession` from `@livekit/agents` `voice/avatar`, started **before**
`session.start` — its base class warns if started after) can replace that output with a `DataStreamAudioOutput`
without any other change here.

Publishing `vip.state`: `ctx.room.localParticipant.sendText(JSON.stringify(event), { topic: TOPICS.state })`.
`patient_emotion` carries `turn` and `at: Date.now()` (reply start) — it is the only input any embodiment uses.
`patient_emotion` always; `turn_debug` and snapshots only when `DispatchMetadata.debug` (or `set_debug`) is true.
Golden event shapes: `FIXTURE_VOICE_TURN` in `@vip/shared/testing`.

### 4.4 Persona timing → `turnHandling` (field names verified in `dist/voice/turn_config/*.d.ts`, ms)

```ts
const turnHandling: Partial<TurnHandlingOptions> = {
  turnDetection: new livekit.turnDetector.EnglishModel(),          // local ONNX; NEVER leave undefined (see below)
  endpointing: { minDelay: timing.minEndpointingMs, maxDelay: timing.maxEndpointingMs },
  interruption: { mode: "vad", minDuration: timing.minInterruptionMs },
  preemptiveGeneration: { enabled: false },
};
```

- `interruption.mode: "vad"` is required: `cli dev` sets `LIVEKIT_DEV_MODE=1` (`dist/cli.js`), and in dev mode with
  `mode` unset `AgentActivity.resolveInterruptionDetector` creates the `AdaptiveInterruptionDetector`, which calls
  LiveKit Cloud inference (we have no Cloud, D-CM6).
- `turnDetection` unset makes `AgentSession` build a default `inference.TurnDetector` (`agent_session.js` l. 354) —
  also Cloud. Always pass `EnglishModel` (files via `npx livekit-agents download-files`).
- `preemptiveGeneration` would call `llmNode` before the turn is final → would call `engine.respond` twice. Keep it off.
- The old top-level `minEndpointingDelay` etc. are deprecated in 1.11.

### 4.5 ENGINE switch

`fake` → `fakeEngineFactory` (no chat LLM cost; STT/TTS still cost); `real` → `@vip/engine`. With `real`,
`SPEAKER=template` (default) is free; `SPEAKER=llm` costs tokens — only after your human's yes.

## 5. Libraries (all Stage-1 libraries are installed — do not add others in Stage 1)

| Need | Use | Status |
|---|---|---|
| Voice agent, VAD, turn detector, OpenAI STT/TTS | `@livekit/agents` 1.11.0, `@livekit/agents-plugin-silero` / `-livekit` / `-openai` 1.11.0 | installed |
| Room API (`sendText`, `registerTextStreamHandler`) | `@livekit/rtc-node` 1.2.3 | installed |
| Token script | `livekit-server-sdk` 2.20.1 (`AccessToken`, `RoomConfiguration`, `RoomAgentDispatch`) | in the tree; declare in agent (README §8) |
| Validation, env | `zod` 4.6.7, `dotenv` 18.0.10 (`import "dotenv/config"` with the repo-root `.env` path) | installed |
| Dev runner | `tsx` 4.23.15 (root) | installed |
| Turn logs | `createTurnLogger` (T-CM2); until then a 5-line JSONL writer typed as `TurnLogger` | — |

## 6. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype)

1. **S1.1 Local LiveKit + token + bare worker** (1 h): `brew install livekit`, `livekit-server --dev`,
   `npx livekit-agents download-files`, `scripts/token.ts`, `main.ts` with `fakeEngineFactory`, placeholder LLM,
   `PatientAgent.llmNode` calling `open`/`respond`, default TTS voice. ✔ join from the Playground (or `slice.html`),
   hear the opener; say "Do you smoke?" → hear "Now and then."; OpenAI usage shows no chat-completion request.
2. **S1.2 Emotional TTS + latency** (1 h): `ttsNode` override with per-reply `instructions`/`speed`/voice;
   `firstAudioMs` per turn logged. ✔ log shows a different `ttsInstructions` for two personas and `firstAudioMs` for
   every turn. **→ M1v (target Sat ~08:00)**
3. **S1.3 Commit + `vip.state` + `lk.chat`** (1 h): commit on `conversation_item_added`; `session_started`,
   `patient_emotion` (before the first delta), `session_ended` on end trigger and on `vip.control end_session`
   (snapshot only with debug); `pickEngineCall` tests. ✔ typing "Do you smoke?" on `lk.chat` (Playground chat box)
   advances `F-smoking` exactly like the spoken question (log).
4. **S1.4 Persona timing + turn log** (1 h): `timingToTurnHandling(profile.timing)` (4.4), one `TurnLogLine` per
   commit (`mode:"voice"`, `latency.firstAudioMs`, `ttsInstructions`), `turn_debug` when debug. ✔ log shows the
   `turnHandling` used per persona and no adaptive-interruption / inference connection; P-impatient answers sooner
   after you stop than P-withdrawn.
5. **S1.5 Web page** (0.5 h, with T-CM5): T-CM5's page connects with the server token. ✔ spoken conversation in our
   page with the fake engine. **→ M3**
6. **S1.6 Real engine** (0.5–1 h, when T-CM2's `createEngineFactory` works): `ENGINE=real`, `SPEAKER=template`;
   `SPEAKER=llm` only after the human's yes. ✔ 10-turn voice chat on angina P-downplayer with released facts in the
   log. **→ M4**

### Stage 2 (after the demo works)

- Exact interruption commit: barge-in aborts the Speaker; verify in the log that unheard facts stay hidden.
- p50/p95 `firstAudioMs` printed at session end; git SHA in the `engine` field.
- STT model comparison (`gpt-4o-transcribe` vs `gpt-4o-mini-transcribe`), `keytermsOptions` for lay/medical terms.
- Per-sentence TTS instructions (needs T-CM3 per-sentence tags); reconnect handling.

## 7. Test plan

Default tests use `fakeEngineFactory` and never open LiveKit or OpenAI connections.

- `agent/test/mapping.test.ts`: pure helpers only (extract them): `pickEngineCall` (opener, new user message,
  same id twice → skip, empty text → skip, `studentInterrupted` from the previous assistant item), `timingToTurnHandling`
  (always `interruption.mode === "vad"`, `preemptiveGeneration.enabled === false`), `latencyFrom(events)`,
  `toTurnDebug(plan, commit, …)`, `parseDispatchMetadata` (bad JSON → error), control-message parsing,
  `sessionEndedEvent(reason, debug, snapshot)` (no `snapshot` key when debug is false).
- Manual check (write it into the status file): 5-minute voice chat per persona with the fake engine, then the real
  engine; note `firstAudioMs` per turn, stuck turns, interruption behaviour, typed `lk.chat` input.

## 8. Acceptance criteria (Stage 1)

- `npm run check` green; default tests make no network calls.
- Voice: the browser joins via a token (script, later T-CM5's server), the agent is dispatched, the opener is spoken,
  10 turns work, typed `lk.chat` input goes through the engine, end via `vip.control`.
- Per-reply TTS instructions applied (log `ttsInstructions`); persona timing applied (log the `turnHandling`).
- One `TurnLogLine` per committed turn with `latency.firstAudioMs`.
- `turn_debug` and snapshots never sent when `debug` is false; no secret in logs.
- Avatar-ready (documented, not implemented): the code path works unchanged if an `AvatarSession` is started before
  `session.start` — all patient audio goes through `session.output.audio`; note in the status file how to plug one in.

## 9. Risks and gotchas (verified against the installed versions)

- **The session needs an `llm` instance** even though `llmNode` is overridden: `agent_activity.js` returns early on
  user turns when `this.llm === undefined`, and `generateReply()` throws "trying to generate reply without an LLM
  model". Pass a placeholder (`new openai.LLM({ model: "gpt-4.1-mini" })`, never called because `llmNode` never
  delegates) — verify no request is made (OpenAI usage page).
- `openai.TTS` `voice` is typed `TTSVoices` (`'alloy' | 'ash' | 'ballad' | 'coral' | 'echo' | 'fable' | 'nova' | 'onyx' | 'sage' | 'shimmer'`,
  `@livekit/agents-plugin-openai/dist/models.d.ts`); our `VoiceProfile.ttsVoice` is a `string` → validate with a zod
  enum and cast (`as TTSVoices`).
- OpenAI TTS plugin: **`updateOptions` does not accept `instructions`**, but `synthesize()` reads them at call time →
  construct a TTS per reply (or per affect change) in `ttsNode`. OpenAI TTS is non-streaming
  (`capabilities.streaming = false`), so audio starts after the first full sentence; short first sentences matter.
- gpt-4o-mini-tts has **no inline audio tags**; engine text is already clean. Never pass `[sighs]` to TTS.
- **Heard text is estimated:** OpenAI TTS has no word alignment, so the truncated `conversation_item_added` text on
  barge-in comes from LiveKit's transcription sync estimate. "Sentence fully heard" in `engine.commit` is
  approximate (± a few words) — acceptable for the prototype; log `interrupted` turns.
- STT plugin defaults to `useRealtime: true` (streaming with interim results).
- Turn detector model files: `npx livekit-agents download-files` once (the `download-files` subcommand of
  `cli.runApp` is deprecated since 1.4.4).
- Make sure the opener also produces a `conversation_item_added` item and gets committed.
- Explicit dispatch: worker `agentName` must equal `AGENT_NAME` ("vip-patient"); without a dispatch in the token the
  agent never joins.
- LiveKit local dev server: `livekit-server --dev` (keys `devkey`/`secret`, `ws://localhost:7880`) — D-CM6, no Cloud.
- Browser autoplay: audio starts only after a user gesture (Playground "Connect" / T-CM5's Start button).
- OpenAI STT/TTS run outside the EU (D-CM7) — synthetic cases and team voices only.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM4 Stage 1 done: agent (npm run dev -w @vip/agent, agentName vip-patient, §2 events, engine called in llmNode incl. lk.chat); ENGINE=fake|real; firstAudioMs per turn = <n> ms (<model set>). Known gaps: …`
