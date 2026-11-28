# T-CM10 — Voice pipeline A: OpenAI Realtime (speech-to-speech), A/B against the cascade

> Self-contained brief. **Stage 1, experimental track:** runs in parallel, never blocks M4/M5 (the demo falls back to
> the cascade, B). Read first: `CLAUDE.md`, [`docs/build/README.md`](README.md) (§2 one turn, §9 voice pipelines),
> [T-CM4](T-CM4-voice-backend.md) (§3 pipeline seam, §4, §9 gotchas — the same LiveKit worker), `coordination/DECISIONS.md`
> OD-1 / D-CM14, CONTRACTS §2 0.3.2, §5 0.1.3 (`externalSpeaker`, `speakerPrompt`, commit rule) and §5 0.1.4 (hybrid Director, `direction` / `memory`, D-CM15; Stage 2 since D-CM16) and §5 0.1.5 (Stage-1 brain, D-CM16),
> `docs/vip-design/research/06-voice-emotion-avatar.md` (S2S findings: role confusion, oversharing).
> Branch: `t-cm10-realtime` · Issue: [#14](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/14) (`T-CM10`) · Area: `voice`.

## 1. Goal

Run the same patient with **OpenAI Realtime** as the voice (pipeline A) and compare it with the cascade (pipeline B,
T-CM4) on the same scripts: first-audio latency, leaks, interruptions, naturalness, cost. Result: a short A/B report
and the team's choice for the demo.

**The Director stays in charge in A.** The realtime model only *speaks*; what it may say comes from our engine:

```text
student audio ─▶ realtime model (input transcription) ─▶ student text
   ─▶ encounter.turn(text)  → Analyzer → DisclosurePolicy (reads SessionState: what is already revealed) → Affect
   ─▶ reply.speakerPrompt (released lay wording only + persona + tone)  ─▶ realtime model speaks
   ─▶ output transcript (truncated at barge-in) ─▶ encounter.commit(replyId, {heardText, interrupted})
   ─▶ engine.commit updates SessionState (fact stages) ─▶ next turn's DisclosurePolicy plans from it
```

The feedback loop "what was heard goes back to the Director" is identical to B; only the matching differs (no
`{F-id}` markers in speech → matched on the heard transcript, CONTRACTS §5 0.1.3, T-CM2 4.4).

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/agent/src/pipelines/realtime/`, `apps/agent/test/pipelines/realtime/` | `apps/agent/src/main.ts`, `pipelines/{types,index}.ts`, `pipelines/cascade/` (T-CM4) — one registry line in `pipelines/index.ts` |
| `docs/build/voice-ab-report.md` (the A/B result) | `packages/engine/**` (external-speaker branch: T-CM2 S1.5b; `renderSpeakerPrompt`: T-CM3 S1.4b) |
| `externalSpeaker` support in the fake engine (`packages/shared/src/testing/fakeEngine.ts`, additive, D-CM9 → CM) | `apps/server`, `apps/web` (T-CM5 adds the A/B select) |

## 3. Interfaces

**Implements** `VoicePipelineImpl` (T-CM4 §3): `name: "realtime"`, `externalSpeaker: true`, `start(ctx)`.
**Consumes:** `EncounterReply.speakerPrompt` (via `PatientReply`), `encounter.open/turn/commit`, `PersonaProfile`
(timing → turn handling; `voice` → realtime voice via a per-provider voice map), `DispatchMetadata.pipeline`.

Verified in the installed `@livekit/agents` 1.11.0 (`dist/llm/openai_realtime/realtime_model.d.ts`, `dist/llm/realtime.d.ts`,
`dist/voice/agent.d.ts`): `new openai.realtime.RealtimeModel({ model, voice, inputAudioTranscription, turnDetection, speed })`
(default model `gpt-realtime`; `turnDetection: null` disables server-side auto replies); the session has
`updateInstructions(text)`, `generateReply(instructions?)`, `interrupt()`, `truncate(...)`; `AgentSession({ llm: RealtimeModel })`
is supported; audio leaves through `realtimeAudioOutputNode` → `session.output.audio` (so a live avatar still works).
**Not verified yet (S1.1 spike):** which hook gives the final student transcript *before* the reply is generated when
`turnDetection: null` + LiveKit's own VAD/turn detector, and whether `onUserTurnCompleted` + `updateInstructions` or
`generateReply({instructions})` is the cleaner way to inject `speakerPrompt` per turn.

## 4. Behaviour spec

- **Gated mode (default, `REALTIME_GATING=gated`):** server auto-reply off; LiveKit VAD + turn detector with the
  persona's timing (same `timingToTurnHandling` as T-CM4); on the final student transcript → `encounter.turn` →
  inject `reply.speakerPrompt` → one realtime response. Typed `lk.chat` input must reach the same path (the default text
  callback bypasses it — custom `textInputCallback`).
- **D-CM16 (Stage 1): the prompt carries the brain's direction; nothing else.** With `DIRECTOR=llm` `speakerPrompt` includes the guarded stage direction (`intent` + `note`) from the brain; `memory` is Stage 2 (Reflector) and unset. The brain call adds up to `BRAIN_TIMEOUT_MS` (1500, provisional; typically +0.4–0.8 s, unverified) to the gated path before the prompt is injected: measure it in the A/B run (`DIRECTOR=rules` vs `llm`, both pipelines). Original D-CM15 text, kept (Stage 2 variant):
- **Direction and memory (D-CM15, `director: "hybrid"`, Stage 2 since D-CM16):** `speakerPrompt` (from T-CM3's `renderSpeakerPrompt`) now also carries the guarded stage direction (`intent` + `note`) and the improvised-details memory of `SpeakerContext` v0.3.1. Nothing to build here beyond injecting the string as before; the pipeline never sees the Reflector, the analyzer or any case data. The hybrid analyzer adds at most `ANALYZER_TIMEOUT_MS` (350 ms) to the gated path before the prompt is injected: measure it in the A/B run (`DIRECTOR=rules` vs `hybrid`, both pipelines), since A's latency advantage is already thin in gated mode.
- **Open mode (optional, `REALTIME_GATING=open`, comparison only):** server VAD auto-replies, one session prompt with
  persona + disclosure rules; no per-turn gating. Shows what gating buys (leak count). Never the default; never in the demo.
- **Emotion:** the voice is fixed per session (realtime voice list ≠ TTS voice list → per-provider voice map, like
  D-CM13); tone per reply comes from the VoiceStyler line inside `speakerPrompt`. `patient_emotion` events come from
  the Encounter as in B, so the face works unchanged.
- **Commit:** on `conversation_item_added` (assistant) → `encounter.commit(replyId, {heardText: item.textContent,
  interrupted: item.interrupted}, {latency})`. Suspected leaks are engine events in the turn log.
- **Turn log / latency:** `models.speaker = "realtime:<model>"`, `firstAudioMs` measured exactly as in T-CM4 (same
  helper), so A and B are comparable line by line.

## 5. Libraries

All installed: `@livekit/agents` 1.11.0 + `@livekit/agents-plugin-openai` 1.11.0 (realtime included). No new package.

## 6. Plan (each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

0. **S1.0 Budget (human, paid):** realtime audio costs more per minute than the cascade; ask for a budget, write it in
   your status file, estimate per session from the OpenAI pricing page before each run.
1. **S1.1 Spike** (1 h, after T-CM4 S1.1: local LiveKit + token script exist): standalone realtime worker with the fake
   engine (`externalSpeaker: true` → fake `speakerPrompt` = "Say exactly: <answer>"), answer the open question in §3.
   ✔ say "Do you smoke?" → hear "Now and then."; `firstAudioMs` logged; findings posted on the issue. **D-CM17 (research 16 §6): also verify in the spike whether `response.create` / `generateReply({instructions})` per-turn instructions override or append to the session instructions (pinned version's API reference) and note it on the issue.**
2. **S1.2 Pipeline in the seam** (1 h, after T-CM4 S1.3): `pipelines/realtime/` behind `VoicePipelineImpl`; typed input.
   ✔ `VOICE_PIPELINE=realtime` and `pipeline: "realtime"` in the token both work; unit tests for pure helpers (no network). Passes the marks it can observe (`marks.firstAudio` from the playback start, `transcriptFinal` / `eou` from the Realtime input-transcription events if available, README §9 "Latency tracking") in the commit's `latency`; absent marks stay absent. Planning step first (README §8).
3. **S1.3 Real engine** (1 h, after T-CM2 S1.5b + T-CM3 S1.4b): commit → stages advance; interrupted reply leaves the
   fact releasable. ✔ 10-turn chat on angina P-downplayer, log shows stages and no `leak_suspect`.
4. **S1.4 A/B run** (1 h, paid, within budget): same 10-turn script, both personas, A-gated vs. B (and optionally A-open):
   `firstAudioMs` p50/p95 and the per-hop table from `npm run latency` (pipeline A fills `brainMs`, `guardMs`, `actorFirstTokenMs`, `firstAudioMs`, and `eou` / `transcriptFinal` if the Realtime API exposes them; no `ttsRequest` marks; paste into `docs/build/latency-baseline.md`, R6), `leak_suspect` count, interruptions handled, blind 1–5 naturalness rating by two teammates,
   cost per minute (usage page). ✔ `docs/build/voice-ab-report.md` + `→ CM` with a recommendation; the human decides
   the demo pipeline (new decision line).

## 7. Acceptance criteria

- Switching is per session (`pipeline` in the request/token) or per env (`VOICE_PIPELINE`); B keeps working unchanged.
- In gated mode the realtime model never receives anything outside `SpeakerContext` (prompt snapshot test, also with `direction` / `memory` set).
  **D-CM25:** this holds for the instructions only. The student's audio and the model's earlier replies stay in the realtime conversation (accepted, documented risk; the spike measures it).
- What was heard is committed every turn; the next plan reads it (log).
- `npm run check` green; default tests make no network calls.

## 7b. Research 16 (D-CM17) — Stage 2 / measure first for pipeline A, one line each

- Per-turn closed-world non-answer line ("Student asked about X. You have nothing to add; say you are not sure / have not noticed anything") and "say only this, add nothing medical" for released facts (16 #2) · static session role block with NEVER lines (never ask the doctor about their symptoms; never name a diagnosis, test or treatment; not medically trained; capitals for the 3-4 key rules) + 2 non-medical few-shot lines, no conflict with the per-turn block (16 #4) · per-turn sentence cap + generous `max_output_tokens` (16 #5) · log-only monitor on the heard transcript: `out_of_role`, diagnosis / drug lexicon hit, `unprompted_reply` events like `leak_suspect` (16 #6, 14 C6) · medical-term allowlist monitor (false-positive rate first, 16 #10) · A/B report columns IMC / role break / lie collapse (T-CM7, 16 §4; A may be the demo pipeline only if it invents no more than B) · interrupt + truncate on `out_of_role` and next-turn repair line = Stage 2 behind a flag (16 #12-13) · embedding / NLI check of heard sentences off the audio path (16 #14) · A-gated is expected to be about as slow as B (~2.5 s, research 15 §2); only ungated A reaches ~1.0-1.4 s and loses the guard (15 M7).

## 8. Risks

- Gated mode waits for the student transcript before replying → part of A's latency advantage may disappear; that is
  exactly what S1.4 measures.
- Speech-to-speech models improvise and may add medical details not in the prompt (research 06: role confusion,
  oversharing) → `leak_suspect` only catches *known* facts; also read transcripts for invented findings.
- Stage direction is a hint to a model that improvises: it may over- or under-play it; read transcripts for direction leaks (the engine already drops notes that match unreleased facts, T-CM2 S1.4c).
- Realtime voice can't change mid-session; emotion only via tone instructions.
- Audio processed by OpenAI outside the EU (D-CM7): synthetic cases, team voices only.

## 9. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM10 done: pipeline A (realtime, gated) selectable per session; A/B: firstAudioMs p50 A <n> / B <m> ms, leaks A <x> / B <y>, naturalness A <a> / B <b>; report docs/build/voice-ab-report.md; recommendation: …`
