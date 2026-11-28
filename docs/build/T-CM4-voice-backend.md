# T-CM4 — Voice agent (LiveKit Agents worker)

> Self-contained brief. Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 diagram, §8 conventions),
> `coordination/CONTRACTS.md` §2, §3, §5, `packages/shared/src/{protocol,runtime,turnlog,encounter}.ts`,
> `packages/shared/src/testing/` (fake engine, fixtures). Branch: `t-cm4-voice` · Issue: [#3](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/3) (`T-CM4`) · Area: `voice`.
> Since D-CM10 the HTTP server is **T-CM5**; this task is the LiveKit agent only.

## 1. Goal

Run the patient engine behind a **LiveKit Agents (Node) worker**: mic → OpenAI STT → engine → OpenAI TTS with
per-reply emotion `instructions`, persona turn timing, latency per turn. **Prove the risky path first**: the first
checkpoint is a thin voice slice that works with a local LiveKit server, a token from a small script and the fake
engine — no server, no web app needed. Then T-CM5's page plugs in, and `ENGINE=real` + `SPEAKER=template` as soon
as T-CM2's engine works.

**Provider-swappable (D-CM13, README §9):** OpenAI is the Stage-1 provider, but STT/TTS live behind one provider
module so ElevenLabs (T-CM9, Stage 2) is one adapter file plus `TTS_PROVIDER=elevenlabs` — no change to `main.ts`,
`PatientAgent`, the engine or the Encounter.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/agent/` (src, scripts, test, tsconfig, package.json scripts) | `packages/engine/**` (T-CM2/T-CM3) — consume `@vip/engine` exports only |
| | `apps/server/**`, `apps/web/**` (T-CM5) |
| | `packages/shared/src` — additive changes allowed (D-CM9: patch bump + changelog + `→ CM`); breaking: ask CM first |
| | `.env.example` (T-CM6) — post the vars you need in MESSAGES `→ CM` |

## 3. Interfaces

**Consumes:** `Encounter`, `EncounterReply`, `EncounterEvent`, `CreateEncounter` (`encounter.ts`);
`PatientEngineFactory`, `CaseRepository`, `EngineEnvConfig`, `SpokenReport` (`runtime.ts`); `TurnLogger`,
`CreateTurnLogger` (`turnlog.ts`); from `@vip/engine`: `createEncounter` (T-CM6), `createEngineFactory`,
`FileCaseRepository`, `findRepoRoot`, `loadEngineConfig`, `createLlmClient`, `createTurnLogger` (T-CM2); fake:
`fakeEngineFactory` from `@vip/shared/testing`. All signatures are typed in `@vip/shared`, so you can code against them
before `@vip/engine` exists.

**Implements:** the LiveKit **transport adapter** for the Encounter: LiveKit hooks → `encounter.open/turn/commit`,
Encounter `state` events → `vip.state`, `vip.control` → `encounter.control`, plus voice-only measurements (STT, first
audio). The Encounter (T-CM6, `packages/engine/src/encounter/`) owns everything transport-free: `patient_emotion` /
`turn_debug` / `session_ended` construction, the debug-gating / leak rule, latency bookkeeping, `TurnLogLine` writing,
the pending-commit rule. Do not re-implement those here.

**Also implements the voice-pipeline seam (D-CM14, README §9)** so pipeline A (OpenAI Realtime, T-CM10) plugs in
next to the cascade (B, this task) without touching `main.ts` again:

```ts
// apps/agent/src/pipelines/types.ts
export interface PipelineContext { encounter: Encounter; profile: PersonaProfile; meta: DispatchMetadata; cfg: EngineEnvConfig; room: Room; publish(e: VipStateEvent): void }
export interface VoicePipelineImpl {
  name: VoicePipeline;                       // "cascade" | "realtime" (protocol.ts)
  externalSpeaker: boolean;                  // cascade false, realtime true → EngineConfig.externalSpeaker
  start(ctx: PipelineContext): Promise<voice.AgentSession>;   // builds session + agent, calls session.start
}
// apps/agent/src/pipelines/index.ts: pickPipeline(meta, env) = meta.pipeline ?? env.VOICE_PIPELINE ?? DEFAULT_VOICE_PIPELINE
// apps/agent/src/pipelines/cascade/  ← everything in 4.2 step 4–5 and 4.3 (PatientAgent, providers)
// apps/agent/src/pipelines/realtime/ ← T-CM10
```

`main.ts` keeps only what both pipelines share: dispatch parsing, case + engine (with `externalSpeaker` from the
chosen pipeline), Encounter, `vip.state` publishing, `vip.control` handling, close. Unknown pipeline → `vip.state`
error + `encounter.end("error")`. Do this split in **S1.3** (when you adapt to the Encounter anyway).

**Also implements the voice-provider seam (README §9, D-CM13)** in `apps/agent/src/providers/`:

```ts
// providers/types.ts — agent-internal (uses LiveKit types, so not in packages/shared)
export interface TtsAdapter {
  name: string;                 // "openai" | "elevenlabs" | …  → Encounter models.tts / TurnLogLine
  model: string;                // TTS_MODEL of that provider
  input: "text" | "segments";   // which PatientReply view ttsNode feeds (Stage 1: "text")
  /** TTS instance for this reply; may cache. Reads only provider-neutral data + its own fields. */
  forReply(reply: PatientReply, voice: VoiceProfile): tts.TTS;
}
export interface SttFactory { name: string; model: string; create(): stt.STT }
// providers/index.ts
export function createVoiceProviders(env: NodeJS.ProcessEnv): { tts: TtsAdapter; stt: SttFactory }; // TTS_PROVIDER / STT_PROVIDER, default "openai"; unknown → throw at startup
// providers/openai.ts — the only file importing openai.STT / openai.TTS
export const openaiTts: (env) => TtsAdapter;   // uses reply.tts {voice, instructions, speed}
export const openaiStt: (env) => SttFactory;
```

Rules: `main.ts` and `PatientAgent` never import a provider plugin's STT/TTS; the OpenAI adapter is the only reader of
`PatientReply.tts.instructions`; voice ids are per provider (the case's `ttsVoiceId` is an OpenAI name — validate it
inside `openai.ts`, not in `main.ts`). The placeholder `openai.LLM` (§9) stays in `main.ts`; it is not a provider.

**Before the Encounter lands (T-CM6 S1.0, Sat ~06:00):** S1.1/S1.2 use the fake engine directly (`engine.open` /
`engine.respond` in `llmNode`, `reply.tts` in `ttsNode`). **Before T-CM2 lands:** load cases with a 10-line
`RawCaseRepository` (JSON.parse of `cases/*.case.json`, no validation) behind `CaseRepository`; write turn logs with a
5-line `TurnLogger` (append `JSON.stringify(line)`); delete both when `@vip/engine` exports the real ones.

## 4. Behaviour spec

### 4.1 Token script (slice only; the real token comes from T-CM5's server)

`apps/agent/scripts/token.ts` (~15 lines, `npm run token -w @vip/agent -- --case <id> --persona <P-id> [--debug]`, `tsx`):
`new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {identity: "student-" + sessionId, ttl: "15m"})`,
`addGrant({roomJoin: true, room: "vip-" + sessionId, canPublish: true, canSubscribe: true, canPublishData: true})`,
`at.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta satisfies DispatchMetadata) })] })`;
print `LIVEKIT_URL` and `await at.toJwt()`. `livekit-server-sdk` 2.20.1 is already declared in
`apps/agent/package.json` and installed (`npm ci`). T-CM5's server uses the same code — copy it into a shared helper
only if both need it.

Join with the **LiveKit Agents Playground** (https://agents-playground.livekit.io → manual URL + token). If the
browser refuses `ws://localhost:7880` from the https page, use a minimal page `apps/agent/scripts/slice.html`
(livekit-client from the `node_modules` build or a CDN: connect, enable mic, attach remote audio; ~40 lines) served
with `npx vite apps/agent/scripts`.

### 4.2 Worker (`apps/agent/src/main.ts`)

Entry: `defineAgent({ prewarm, entry })` + `cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }))`
(`WorkerOptions` is an alias of `ServerOptions` in 1.11). `agentName` set ⇒ explicit dispatch only (the token dispatches it).

`prewarm`: load Silero VAD (`silero.VAD.load()`) into `proc.userData`.

Startup (module top, before anything reads env): `const root = findRepoRoot(); dotenv.config({ path: join(root, ".env") });`
— `npm run dev -w @vip/agent` runs with cwd `apps/agent`, so `import "dotenv/config"` would miss the root `.env`.
`const cfg = loadEngineConfig(process.env, { repoRoot: root })` gives absolute `casesDir` / `logDir`. Before T-CM2's
S1.0 is on main, resolve `join(import.meta.dirname, "../../..")` by hand and replace it later.

`entry(ctx)`:

1. `await ctx.connect()`; parse `ctx.job.metadata` with zod as `DispatchMetadata`.
2. Load the case (`new FileCaseRepository(cfg.casesDir)`), create the engine (`ENGINE=fake|real`; real:
   `createEngineFactory().create({caseFile, personaId, llm: createLlmClient(cfg), config: cfg, sessionId})` —
   `SPEAKER` selects the Speaker inside the factory and `createLlmClient` builds (or no-ops) the LLM client; never
   construct an OpenAI client here).
3. `const encounter = createEncounter({ engine, caseFile, logger: createTurnLogger({dir: cfg.logDir, sessionId}), mode: "voice", debug: meta.debug, allowDebug: cfg.allowDebug, models: {speaker, stt, tts} })`;
   `encounter.on(e => { if (e.kind === "state") publish(e.event) })` — forward **only** `kind: "state"` events.
4. `const providers = createVoiceProviders(process.env)` (once, at startup);
   `new voice.AgentSession({ vad, stt: providers.stt.create(), llm: <placeholder>, tts: providers.tts.forReply(<opener reply or a default>, profile.voice), turnHandling })` — see 4.4.
   (OpenAI adapter: `new openai.STT({ model: STT_MODEL, language: "en" })`, `new openai.TTS({ model: TTS_MODEL, voice })`.)
   Pass `models: {stt: providers.stt.name + ":" + providers.stt.model, tts: providers.tts.name + ":" + providers.tts.model}` to the Encounter.
5. `session.start({ agent: new PatientAgent(encounter, …), room: ctx.room })` (room text input stays on: `lk.chat`).
6. `ctx.room.registerTextStreamHandler(TOPICS.control, …)` → `parseControlMessage(text)` → `encounter.control(msg)`.
   `session_started` is emitted by `encounter.open()`.

### 4.3 Hook mapping (`class PatientAgent extends voice.Agent`, verified in `@livekit/agents` 1.11 `dist/voice/agent.d.ts`)

**The engine is called only in `llmNode`.** Typed `lk.chat` input goes through LiveKit's
`DEFAULT_TEXT_INPUT_CALLBACK` (`dist/voice/room_io/room_io.js`): `sess.interrupt(); sess.generateReply({userInput})`
— this never calls `onUserTurnCompleted`. Both spoken and typed input end up as the last user message in
`chatCtx`, so reading it in `llmNode` is one path for both.

| LiveKit hook / event | Engine call | Notes |
|---|---|---|
| `onEnter()` | — | `this.session.generateReply()` → `llmNode` opens the encounter |
| `llmNode(chatCtx, toolCtx, modelSettings)` | first call: `encounter.open({signal, t0})`; later: last user `ChatMessage` in `chatCtx.items` whose `id` ≠ last handled id → `encounter.turn(msg.textContent, {signal, studentInterrupted, t0})`; nothing new / empty text → return `null` | `studentInterrupted` = the assistant message before it has `interrupted: true`. Set `this.current = reply` (an `EncounterReply`; `patient_emotion` is already published by the Encounter when `turn()` resolves), return `ReadableStream.from(reply.text)`; the stream's `cancel()` aborts the turn's `AbortController`. Put the "which call?" decision in a pure helper `pickEngineCall(items, handledId, opened)` (unit-tested). **Typed input vs. interrupted reply:** `lk.chat` interrupts the patient, and the cut-off reply's `conversation_item_added` may come *after* this `llmNode` call. `encounter.turn` handles it (pending-commit rule, `encounter.ts`): it waits ≤ 300 ms for that commit, else commits the reply as interrupted with unknown heard text (`heardText: ""`), never as fully heard. So never call `engine.respond` directly (its autocommit counts the cut-off reply as heard) |
| `onUserTurnCompleted` | — | not used for the engine (would miss `lk.chat`) |
| `ttsNode(text, modelSettings)` | uses `this.current` | `providers.tts.forReply(this.current, profile.voice)` — the adapter builds/caches the TTS (OpenAI: `new openai.TTS({model, voice: tts.voice as TTSVoices, speed, instructions})`, cache by voice+instructions+speed); wrap in `tts.StreamAdapter` with a sentence tokenizer **only if the TTS is non-streaming** (`capabilities.streaming === false`; ElevenLabs streams), mirror `Agent.default.ttsNode` (`dist/voice/agent.js` ≈ l. 422). Text is already clean — strip nothing. No provider name appears in this hook |
| `transcriptionNode` | default | patient transcript on `lk.transcription` is the clean text |
| `conversation_item_added` (role assistant) | `encounter.commit(replyId, {heardText: item.textContent, interrupted: item.interrupted}, {latency: {sttMs, ttsFirstAudioMs, firstAudioMs}})` | `replyId` = the reply that produced this item (remember it per `llmNode` call; a late commit for a reply the Encounter already closed is ignored). The Encounter then emits `turn_debug` (debug only), writes the `TurnLogLine` and, after an end-trigger reply, `session_ended {reason:"end_trigger"}` |
| `user_state_changed` speaking → listening | — | t0 of the turn (typed input: t0 = `llmNode` start); passed as `t0` to `turn()` |
| `agent_state_changed` → speaking | — | first audio → `firstAudioMs = now − t0`, passed in the commit's `latency` |
| `metrics_collected` | — | EOU delay → `endpointingMs` + `marks.eou`; TTS `ttfb` → `ttsFirstAudioMs` + `marks.ttsFirstAudio` (all in the commit's `latency`); LLM / brain / guard timings come from the engine via the Encounter (README §9 "Latency tracking"); `sttMs` / `marks.transcriptFinal` from `user_input_transcribed` isFinal |
| `agent_false_interruption`, `error`, `close` | — | log; recoverable `error` → publish `vip.state {type:"error", message, recoverable}` (generic text, no case data); fatal error → `encounter.end("error")`; `close` → `encounter.end("user")` (idempotent) |
| `vip.control` (any) | `parseControlMessage(text)` → `encounter.control(msg)` | lenient parser: malformed JSON or an **unknown `type` is ignored and logged** (forward compatibility: e.g. the reserved `{type:"exam"}`), never thrown. `end_session` → the Encounter emits `session_ended {reason:"user"}` (snapshot only if debug), then the agent calls `session.close()`; `set_debug` → the Encounter toggles debug (ignored when `ALLOW_DEBUG` is false) |

**Audio-output rule (avatar-ready, README §9):** patient audio goes only through the `AgentSession`'s standard audio
output (`session.output.audio`, fed by `ttsNode`). Never publish a custom audio track or write audio around the
session. Then a live avatar (LiveKit `AvatarSession` from `@livekit/agents` `voice/avatar`, started **before**
`session.start` — its base class warns if started after) can replace that output with a `DataStreamAudioOutput`
without any other change here.

Publishing `vip.state`: `ctx.room.localParticipant.sendText(JSON.stringify(event), { topic: TOPICS.state })` for every
Encounter event with `kind: "state"` (never `turn_logged`). The Encounter decides what is sent: `patient_emotion`
always (`turn`, `at` = reply start; the only input any embodiment uses), `turn_debug` and snapshots only when debug is
on and allowed. Golden event shapes: `FIXTURE_VOICE_TURN` in `@vip/shared/testing`.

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
  also Cloud. Always pass `EnglishModel` (files via `npm run agent:models`, again after every `npm ci`, #155).
- `preemptiveGeneration` would call `llmNode` before the turn is final → would call `engine.respond` twice. Keep it off. **D-CM17 (research 15 L5): LiveKit 1.11's default is *on* (`defaultPreemptiveGenerationOptions.enabled = true`), so pass `preemptiveGeneration: { enabled: false }` explicitly (already in the session options above; the unit assertion in the test plan must stay).**
- The old top-level `minEndpointingDelay` etc. are deprecated in 1.11.

### 4.5 ENGINE switch

`fake` → `fakeEngineFactory` (no chat LLM cost; STT/TTS still cost); `real` → `@vip/engine`. With `real`,
`SPEAKER=template` (default) is free; `SPEAKER=llm` costs tokens — only after your human's yes. Either way the Encounter
wraps the engine, so nothing else changes.

## 5. Libraries (all Stage-1 libraries are installed — do not add others in Stage 1)

| Need | Use | Status |
|---|---|---|
| Voice agent, VAD, turn detector, OpenAI STT/TTS | `@livekit/agents` 1.11.0, `@livekit/agents-plugin-silero` / `-livekit` / `-openai` 1.11.0 | installed |
| Room API (`sendText`, `registerTextStreamHandler`) | `@livekit/rtc-node` 1.2.3 | installed |
| Token script | `livekit-server-sdk` 2.20.1 (`AccessToken`, `RoomConfiguration`, `RoomAgentDispatch`) | installed (declared in `apps/agent`) |
| Validation, env | `zod` 4.6.7, `dotenv` 18.0.10 (`dotenv.config({ path: join(findRepoRoot(), ".env") })`, not `import "dotenv/config"`) | installed |
| Session orchestration, turn-log lines | `createEncounter` (T-CM6, `@vip/engine`) | S1.0 of T-CM6 |
| Dev runner | `tsx` 4.23.15 (root) | installed |
| Turn logs | `createTurnLogger` (T-CM2), passed to the Encounter; until then a 5-line JSONL writer typed as `TurnLogger` | — |

## 6. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, functions with signatures, tests first,
> library check, risks → written down and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype)

0. **S1.0 Voice-dev budget (paid, before the first live run):** STT + TTS cost money on every spoken turn. Ask your
   human for a voice-dev budget and write it into your status file: **budget: `<to be filled in by the human: $___>`**
   (no amount decided yet). Estimate per session before running (OpenAI STT/TTS per-minute prices, check the pricing
   page), track usage on the OpenAI usage page, and stop and ask again when the budget is used up. No live run
   before this line is filled in.
1. **S1.1 Local LiveKit + token + bare worker** (1 h): `brew install livekit`, `livekit-server --dev`,
   `npx livekit-agents download-files` *(now `npm run agent:models`, #155)*, `scripts/token.ts`, `main.ts` with `fakeEngineFactory` (directly, no
   Encounter yet), dotenv from the repo root, placeholder LLM, `PatientAgent.llmNode` calling `open`/`respond`,
   default TTS voice. ✔ (within the S1.0 budget) join from the Playground (or `slice.html`), hear the opener; say
   "Do you smoke?" → hear "Now and then."; OpenAI usage shows no chat-completion request.
2. **S1.2 Emotional TTS + latency** (1 h): provider module (`providers/{types,openai,index}.ts`, `TTS_PROVIDER` /
   `STT_PROVIDER` default `openai`), `ttsNode` override via `TtsAdapter.forReply` with per-reply `instructions`/`speed`/voice;
   `firstAudioMs` per turn logged. **Per-hop marks (README §9 "Latency tracking", CONTRACTS §2 0.3.3):** all ms since t0, passed in
   the commit's `latency` (the Encounter assembles them): `marks.eou` / `endpointingMs` from `metrics_collected` (EOU
   `endOfUtteranceDelay`), `marks.transcriptFinal` / `sttMs` from `user_input_transcribed` (isFinal), `marks.ttsRequest` /
   `ttsFirstAudio` / `ttsFirstAudioMs` from the TTS metrics `ttfb` (verify the metric field names in `@livekit/agents` 1.11
   `dist/metrics` first), `marks.firstAudio` from `agent_state_changed` → speaking. ✔ log shows a different `ttsInstructions`
   for two personas and `firstAudioMs` for every turn, plus `endpointingMs`, `sttMs`, `ttsFirstAudioMs` in `latency` (visible in
   `npm run latency`; first row of `docs/build/latency-baseline.md`, with T-CM6). Planning step first (README §8). **→ M1v (target Sat ~08:00)**
3. **S1.3 Adapt to the Encounter + `lk.chat` + pipeline seam** (1 h, once T-CM6 S1.0 is on main): move the cascade
   into `pipelines/cascade/` behind `VoicePipelineImpl` (§3, D-CM14); `llmNode` → `encounter.open/turn`,
   `conversation_item_added` → `encounter.commit`, Encounter `state` events → `vip.state`, `vip.control` →
   `parseControlMessage` → `encounter.control`; `pickEngineCall` + parser tests. ✔ typing "Do you smoke?" on `lk.chat`
   (Playground chat box) advances `F-smoking` exactly like the spoken question (log); typing while the patient speaks
   leaves the cut-off fact releasable (log event `commit_missing` or a proper interrupted commit, never "fully heard").
4. **S1.4 Persona timing + voice latency** (1 h): `timingToTurnHandling(profile.timing)` (4.4); t0 / first audio /
   STT / TTS measurements passed to the Encounter (`t0`, commit `latency`; incl. `marks` as in S1.2, `pipeline` into the
   Encounter options so the log line carries it). ✔ log shows the `turnHandling` used per
   persona, `latency.firstAudioMs` on every `TurnLogLine` and no adaptive-interruption / inference connection;
   P-impatient answers sooner after you stop than P-withdrawn.
5. **S1.5 Web page** (0.5 h, with T-CM5): T-CM5's page connects with the server token. ✔ spoken conversation in our
   page with the fake engine. **→ M3**
6. **S1.6 Real engine** (0.5–1 h, when T-CM2's `createEngineFactory` works): `ENGINE=real`, `SPEAKER=template`;
   `SPEAKER=llm` only after the human's yes. ✔ 10-turn voice chat on angina P-downplayer with released facts in the
   log. **→ M4**

### Stage 2 (after the demo works)

- Exact interruption commit: barge-in aborts the Speaker; verify in the log that unheard facts stay hidden.
- p50/p95 `firstAudioMs` printed at session end; git SHA in the `engine` field.
- STT model comparison (`gpt-4o-transcribe` vs `gpt-4o-mini-transcribe`), `keytermsOptions` for lay/medical terms. **D-CM17 / research 15:** the one approved probe (T-CM3 S1.7) also times STT final delay for `gpt-4o-transcribe` vs `gpt-realtime-whisper` vs `gpt-live-transcribe`; the placeholder `gpt-4.1-mini` above is never called (retires 2027-01-14, any live id works); data-channel / `vip.state` payloads in student mode carry no brain internals (CONTRACTS §2 0.3.4); streaming STT (~0.1 s final) + faster TTS = the route to the 1.3 s stretch (Stage 2, T-CM9); network RTT to `api.openai.com` vs `eu.api.openai.com` (15 M6).
- Per-sentence TTS instructions (needs T-CM3 per-sentence tags); reconnect handling.
- ElevenLabs TTS adapter: separate task **T-CM9** ([brief](T-CM9-elevenlabs-tts.md)); it only adds `src/providers/elevenlabs.ts`.

## 7. Test plan

Default tests use `fakeEngineFactory` and never open LiveKit or OpenAI connections.

- `agent/test/mapping.test.ts`: pure helpers only (extract them): `pickEngineCall` (opener, new user message,
  same id twice → skip, empty text → skip, `studentInterrupted` from the previous assistant item), `timingToTurnHandling`
  (always `interruption.mode === "vad"`, `preemptiveGeneration.enabled === false`), `latencyFrom(events)`,
  `parseDispatchMetadata` (bad JSON → error), `parseControlMessage` (valid messages; malformed JSON → `undefined`;
  **unknown `type` (e.g. `{"type":"exam","examId":"X-1"}`) → `undefined` + one log line, no throw**).
  `turn_debug` / `session_ended` construction and debug gating are tested once, in T-CM6's Encounter tests.
- `agent/test/providers.test.ts`: `createVoiceProviders` (default `openai`; unknown name → throws); for **every
  registered adapter** (a list, so T-CM9 only appends ElevenLabs): `forReply` on a fake `PatientReply` with two
  different affects returns a TTS with the expected options (construct only, no network; dummy key). OpenAI adapter:
  invalid `ttsVoiceId` → clear error. A grep-style test: no file outside `src/providers/` imports `openai.TTS` / `openai.STT`.
- Manual check (write it into the status file): 5-minute voice chat per persona with the fake engine, then the real
  engine; note `firstAudioMs` per turn, stuck turns, interruption behaviour, typed `lk.chat` input.

## 8. Acceptance criteria (Stage 1)

- `npm run check` green; default tests make no network calls.
- Voice: the browser joins via a token (script, later T-CM5's server), the agent is dispatched, the opener is spoken,
  10 turns work, typed `lk.chat` input goes through the engine, end via `vip.control`.
- Per-reply TTS instructions applied (log `ttsInstructions`); persona timing applied (log the `turnHandling`).
- One `TurnLogLine` per committed turn with `latency.firstAudioMs`.
- `turn_debug` and snapshots never sent when `debug` is false or `ALLOW_DEBUG` is false (the agent forwards only
  Encounter `state` events); no secret in logs.
- Unknown `vip.control` types are ignored and logged.
- Provider-swappable: STT/TTS built only in `src/providers/` and chosen by `TTS_PROVIDER` / `STT_PROVIDER`
  (default `openai`); `models.tts` in the turn log names provider + model. Adding ElevenLabs (T-CM9) needs no change
  outside `src/providers/` and its test list.
- Avatar-ready (documented, not implemented): the code path works unchanged if an `AvatarSession` is started before
  `session.start` — all patient audio goes through `session.output.audio`; note in the status file how to plug one in.

## 9. Risks and gotchas (verified against the installed versions)

- **The session needs an `llm` instance** even though `llmNode` is overridden: `agent_activity.js` returns early on
  user turns when `this.llm === undefined`, and `generateReply()` throws "trying to generate reply without an LLM
  model". Pass a placeholder LiveKit plugin instance (`new openai.LLM({ model: "gpt-4.1-mini" })`, never called
  because `llmNode` never delegates) — verify no request is made (OpenAI usage page). This is LiveKit's plugin
  object, not our `LlmClient`; the engine's client always comes from `createLlmClient(cfg)`.
- `openai.TTS` `voice` is typed `TTSVoices` (`'alloy' | 'ash' | 'ballad' | 'coral' | 'echo' | 'fable' | 'nova' | 'onyx' | 'sage' | 'shimmer'`,
  `@livekit/agents-plugin-openai/dist/models.d.ts`); our `VoiceProfile.ttsVoice` is a `string` → validate with a zod
  enum and cast (`as TTSVoices`).
- OpenAI TTS plugin: **`updateOptions` does not accept `instructions`**, but `synthesize()` reads them at call time →
  construct a TTS per reply (or per affect change) in `ttsNode`. OpenAI TTS is non-streaming
  (`capabilities.streaming = false`), so audio starts after the first full sentence; short first sentences matter.
- gpt-4o-mini-tts has **no inline audio tags**; engine text is already clean. Never pass `[sighs]` to TTS.
- Don't let OpenAI specifics leak out of `src/providers/openai.ts` (the `TTSVoices` cast, `instructions`, the
  per-reply-instance trick, the non-streaming `StreamAdapter`): each is OpenAI-only and would block T-CM9.
- **Heard text is estimated:** OpenAI TTS has no word alignment, so the truncated `conversation_item_added` text on
  barge-in comes from LiveKit's transcription sync estimate. "Sentence fully heard" in `engine.commit` is
  approximate (± a few words) — acceptable for the prototype; log `interrupted` turns.
- STT plugin defaults to `useRealtime: true` (streaming with interim results).
- Turn detector model files: `npx livekit-agents download-files` once (the `download-files` subcommand of
  `cli.runApp` is deprecated since 1.4.4). *(Superseded by #155, kept: `npm run agent:models` after every `npm ci`;
  it runs that `cli.runApp` subcommand, which still works in 1.11.)*
- Make sure the opener also produces a `conversation_item_added` item and gets committed.
- Explicit dispatch: worker `agentName` must equal `AGENT_NAME` ("vip-patient"); without a dispatch in the token the
  agent never joins.
- LiveKit local dev server: `livekit-server --dev` (keys `devkey`/`secret`, `ws://localhost:7880`) — D-CM6, no Cloud.
- Browser autoplay: audio starts only after a user gesture (Playground "Connect" / T-CM5's Start button).
- OpenAI STT/TTS run outside the EU (D-CM7) — synthetic cases and team voices only.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM4 Stage 1 done: agent (npm run dev -w @vip/agent, agentName vip-patient, §2 events via the Encounter, encounter called in llmNode incl. lk.chat); ENGINE=fake|real; firstAudioMs per turn = <n> ms (<model set>). Known gaps: …`
