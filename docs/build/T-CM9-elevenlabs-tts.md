# T-CM9 — ElevenLabs TTS adapter (Stage 2)

> Self-contained brief. **Stage 2: start only after M4 is green** (README §5) and after your human has created an
> ElevenLabs account, put `ELEVEN_API_KEY` into `.env` and given a budget. Read first: `CLAUDE.md`,
> [`docs/build/README.md`](README.md) §9 "Voice providers" (the seam this task plugs into), [T-CM4](T-CM4-voice-backend.md)
> §3 (`TtsAdapter`) and §9 (gotchas), `coordination/DECISIONS.md` D-CM3 / D-CM13,
> `docs/vip-design/research/06-voice-emotion-avatar.md` (TTS table) and `11-voice-privacy-vendor-checks.md`
> (tag passthrough, EU). Branch: `t-cm9-elevenlabs` · Issue: [#13](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/13) (`T-CM9`) · Area: `voice`.

## 1. Goal

Make `TTS_PROVIDER=elevenlabs` work: the same patient, the same engine, the same Encounter, but spoken by ElevenLabs
with emotion from the patient's affect (and, if T-CM3's per-sentence tags exist, inline tags such as `[sighs]`).
Then compare it with OpenAI (first-audio latency, voice quality, cost) and write down which one the demo uses.
**Success = no file outside `apps/agent/src/providers/` (and the case voice map, see 4.3) changes.** If you need to
change anything else, the seam is wrong: stop and post `→ CM` instead of working around it.

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `apps/agent/src/providers/elevenlabs.ts` (+ `elevenlabs.voices.ts` if the fallback map is used) | `apps/agent/src/{main,agent}.ts` and the rest of `apps/agent` (T-CM4) — only the one registry line in `providers/index.ts` and the adapter list in `test/providers.test.ts` |
| `apps/agent/test/providers.elevenlabs.test.ts` | `packages/engine/**`, `apps/server/**`, `apps/web/**` |
| `@livekit/agents-plugin-elevenlabs` in `apps/agent/package.json` (lockfile rule, README §8) | `packages/shared/src` — additive only (D-CM9), e.g. the optional voice map in §1 |

## 3. Interfaces

**Implements** `TtsAdapter` (T-CM4 §3, `apps/agent/src/providers/types.ts`): `name: "elevenlabs"`, `model`
(`TTS_MODEL`, default `eleven_flash_v2_5` or `eleven_turbo_v2_5` — decide by measurement), `input: "text"` (Stage 2a)
or `"segments"` (2b), `forReply(reply, voice)`.

**Consumes only provider-neutral data:** `reply.plan.affect` + `reply.plan.rapport` (`TurnPlan`, §5),
`VoiceProfile.speed` / `allowedTags`, `reply.segments` (`{text, tags}` per sentence, once T-CM3 fills it).
**Never** reads `reply.tts.instructions` (that is the OpenAI adapter's input) and never reinterprets `ttsVoiceId`.

## 4. Behaviour spec

### 4.1 Plugin facts (verified 2026-11-28 in `@livekit/agents-plugin-elevenlabs` 1.11.0 `dist/tts.d.ts`)

- `new elevenlabs.TTS({ apiKey?, voiceId, model, voiceSettings, language: "en", syncAlignment?, ... })`; key falls back to
  `ELEVEN_API_KEY`.
- `voiceSettings {stability, similarity_boost, style?, speed?, use_speaker_boost?}`.
- `updateOptions({voiceId, voiceSettings, model, language})` exists (unlike OpenAI's `instructions`) → keep **one
  instance per session** and update `voiceSettings` per reply instead of constructing a TTS per reply.
- Streams over a WebSocket (input streaming) → no `tts.StreamAdapter` needed, audio can start before the first sentence ends.
- `eleven_v3`, `eleven_v3_conversational`, `eleven_v4`, `eleven_v4_turbo` go through the **text-to-dialogue API**
  (plugin comment) — check their first-audio latency before choosing them; research 11 reported `eleven_v3` failing on
  LiveKit's multi-context WebSocket in an older version.

### 4.2 Affect → voice settings (pure function, unit-tested)

`affectToVoiceSettings(affect: AffectState, rapport: Unit, voice: VoiceProfile): VoiceSettings` — e.g. higher arousal
(anxiety, irritation, pain) → lower `stability` and higher `style`; sadness → lower `speed`; `speed` multiplied by
`VoiceProfile.speed`, clamped to the plugin's range. Table it like T-CM3's VoiceStyler so personas stay distinguishable;
the exact numbers are a tuning checkpoint (S2.3).

### 4.3 Voice ids

ElevenLabs voice ids per persona (6 personas today). Preferred: additive optional
`personality.voice.providerVoices?: { elevenlabs?: string }` in the case schema (§1 patch bump + changelog + `→ CM`,
D-CM9) and in `VoiceProfile` via T-CM3's factory — announce first, because it touches `case.ts` and T-CM3's code.
Fallback without touching anyone: a map `personaId → voiceId` in `providers/elevenlabs.voices.ts` plus one default
voice. Choose voices neutrally (age/sex match, no accent from origin — same rule as `ttsVoiceId`). No voice cloning.

### 4.4 Inline tags (2b, only if T-CM3's `segments` exist)

With `input: "segments"`, `ttsNode` gets per-sentence `{text, tags}`; the adapter writes allowed tags inline
(`[sighs] I don't know.`) only for models that support them. **Tag passthrough is unverified** (research 11): test with
one paid call first; if tags are read aloud, keep `input: "text"` and style via voice settings only.

## 5. Libraries

| Need | Use | Status |
|---|---|---|
| ElevenLabs TTS for LiveKit | `@livekit/agents-plugin-elevenlabs` 1.11.0 (same version as the other agents packages) | **stage 2**: install with the lockfile workflow (README §8), add to `docs/reference-links.md` |

## 6. Plan (Stage 2; each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

0. **S2.0 Account + budget (human):** ElevenLabs account, `ELEVEN_API_KEY` in `.env`, budget written into your status
   file. Check the privacy notes (D-CM7 covers OpenAI only; ask your human whether ElevenLabs outside the EU is OK for
   the demo → new decision line). No live call before this.
1. **S2.1 Adapter with text input** (1 h): install the plugin, `elevenlabs.ts`, registry line, adapter-list test,
   `affectToVoiceSettings` tests (no network). ✔ `npm run check` green; `TTS_PROVIDER=elevenlabs` speaks the opener.
2. **S2.2 Latency A/B** (1 h, paid, within budget): same 10-turn script with `openai` and `elevenlabs`
   (two ElevenLabs models), `firstAudioMs` p50/p95 from the turn logs. ✔ table in the status file + a `→ CM` message
   with the recommendation for the demo.
3. **S2.3 Tuning** (1 h): voice settings per affect so that two personas and two moods are audibly different.
4. **S2.4 (optional) Inline tags** via `segments` (4.4), after the one-call passthrough test.
5. **S2.5 (optional) Heard text from alignment:** check whether `syncAlignment` makes the interrupted
   `conversation_item_added` text exact; if yes, note it for T-CM4 (better `engine.commit` accuracy).

## 7. Acceptance criteria

- Switching is `TTS_PROVIDER=elevenlabs` (+ key) and back with `openai`; nothing else changes; turn log `models.tts`
  shows `elevenlabs:<model>`.
- Default tests make no network calls; the adapter is in T-CM4's provider test list.
- Measured `firstAudioMs` p50 with ElevenLabs is reported next to OpenAI's on the same script.
- Patient emotion is audible from affect alone (no instruction text used).

## 8. Risks

- Cost per character is higher than OpenAI TTS; free tier is small — watch the budget.
- Privacy: ElevenLabs EU residency / zero retention is Enterprise-only (research 11); synthetic cases and team voices only.
- If any change outside `src/providers/` seems necessary, it's a seam bug in T-CM4/T-CM3 — report it, don't patch around it.

## 9. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM9 done: TTS_PROVIDER=elevenlabs (<model>); firstAudioMs p50 <n> ms vs. OpenAI <m> ms; tags: <yes/no>; demo recommendation: …`
