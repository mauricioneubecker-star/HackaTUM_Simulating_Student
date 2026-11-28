/**
 * ElevenLabs TTS adapter (#75, D-CM43; brief T-CM9): `TTS_PROVIDER=elevenlabs`. OpenAI stays the default and fallback.
 *
 * Plugin facts (`@livekit/agents-plugin-elevenlabs` 1.11.0, `dist/tts.d.ts` / `dist/tts.js`, read 2026-11-28):
 * - `new elevenlabs.TTS({ apiKey, voiceId, model, voiceSettings, language })`; the constructor throws without a key
 *   and makes no network call (the WebSocket opens on the first `stream()`).
 * - Streams over a WebSocket (`streaming: true`), so no `tts.StreamAdapter`. `stream()` / `synthesize()` copy the
 *   options at call time, and each instance keeps one warm connection. Hence one cached instance per (voice, settings)
 *   instead of `updateOptions`, which would drop the connection on every change.
 * - `synthesize(text)` (per-sentence path, HTTP streaming endpoint) ignores LiveKit's `connOptions` / `abortSignal`
 *   arguments; it stops on `close()` (its own abort controller), which `segmentAudio.close()` calls.
 *
 * Mapping (no instruction text: ElevenLabs has no equivalent, so `reply.tts.instructions` is never sent):
 * - voice: `ELEVEN_VOICE_ID` (overrides all personas) > {@link ELEVEN_VOICES} by the persona's OpenAI voice name >
 *   a value that already is an ElevenLabs voice id.
 * - emotion (`EncounterReply.emotion` = label + intensity of the affect, D-CM13; the transport never sees the full
 *   plan) → `stability` / `style` ({@link voiceSettingsFor}); `reply.tts.speed` (VoiceStyler, already
 *   affect-shifted) → `speed`, clamped to ElevenLabs' range.
 */
import { tts as lkTts } from "@livekit/agents";
import * as elevenlabs from "@livekit/agents-plugin-elevenlabs";
import type { EmotionLabel, VoiceProfile } from "@vip/shared";
import type { TtsAdapter, TtsReplyInput } from "./types.js";

/** Default model: ElevenLabs' lowest-latency model (P11 first audio); override with `ELEVEN_MODEL`. */
export const DEFAULT_ELEVEN_MODEL = "eleven_flash_v2_5";

/**
 * OpenAI voice name (case `ttsVoiceId`) → ElevenLabs default ("premade") voice id. Chosen by age/sex of the personas
 * that use the voice, never by origin (same rule as `ttsVoiceId`); all American-accented. Ids from ElevenLabs' default
 * voice list (preview URLs, read 2026-11-28 via wavespeed.ai/docs-api/elevenlabs/elevenlabs-voice-id; the official
 * page elevenlabs.io/docs/voices/default-voices blocks bots). Unverified against the API until the first paid call.
 * Tuning checkpoint (T-CM9 S2.3); a case-level `providerVoices` field would replace this table (README §9).
 */
export const ELEVEN_VOICES: Readonly<Record<string, string>> = {
  cedar: "nPczCjzI2devNBz1zQrb", // Brian, middle-aged male (Frank, 58)
  marin: "XrExE9yKIg1WjnnlVkGX", // Matilda, female alto (Linda, 61)
  shimmer: "XrExE9yKIg1WjnnlVkGX", // Matilda (Margaret, 71)
  ballad: "pqHfZKP75CvOlQylNhV4", // Bill, older male (Walter, 74)
  ash: "cjVigY5qzO86Huf0OWal", // Eric, male 40s (Tom, 52)
  sage: "EXAVITQu4vr4xnSDxMaL", // Sarah, female (Sabine, 54)
  // OpenAI voices no case uses today, mapped so a new case never fails:
  alloy: "EXAVITQu4vr4xnSDxMaL", // Sarah
  coral: "XrExE9yKIg1WjnnlVkGX", // Matilda
  nova: "EXAVITQu4vr4xnSDxMaL", // Sarah
  echo: "iP95p4xoKVk53GoZ742B", // Chris
  fable: "iP95p4xoKVk53GoZ742B", // Chris
  onyx: "nPczCjzI2devNBz1zQrb", // Brian
  verse: "cjVigY5qzO86Huf0OWal", // Eric
};

/** ElevenLabs voice ids are 20 alphanumeric characters. */
const VOICE_ID_RE = /^[A-Za-z0-9]{20}$/;

/**
 * ElevenLabs `voice_settings.speed` range. The API docs give no bounds (only "default 1; < 1 slower, > 1 faster",
 * elevenlabs.io/docs/api-reference/voices/settings/update); 0.7–1.2 is the range of ElevenLabs' speed slider.
 */
export const ELEVEN_SPEED_MIN = 0.7;
export const ELEVEN_SPEED_MAX = 1.2;

/** Max cached TTS instances per adapter (voice × quantized settings combinations are few). */
const MAX_CACHE = 32;

/**
 * Resolve the ElevenLabs voice id for a persona.
 * @param voice The persona's voice (`reply.tts.voice` or `VoiceProfile.ttsVoice`): an OpenAI voice name or an
 *   ElevenLabs voice id.
 * @param env Environment (`ELEVEN_VOICE_ID` overrides every persona).
 * @returns The ElevenLabs voice id.
 * @throws Error naming the voice when it is neither mapped nor an ElevenLabs id.
 */
export function elevenVoiceId(voice: string, env: Record<string, string | undefined>): string {
  const override = env.ELEVEN_VOICE_ID?.trim();
  if (override) return override;
  const mapped = Object.hasOwn(ELEVEN_VOICES, voice) ? ELEVEN_VOICES[voice] : undefined;
  if (mapped) return mapped;
  if (VOICE_ID_RE.test(voice)) return voice;
  throw new Error(
    `No ElevenLabs voice for ttsVoiceId "${voice}": add it to ELEVEN_VOICES (apps/agent/src/providers/elevenlabs.ts) or set ELEVEN_VOICE_ID`,
  );
}

/**
 * Clamp a number into a range.
 * @param x Value.
 * @param lo Lower bound.
 * @param hi Upper bound.
 * @returns The clamped value.
 */
function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Round to a grid, so nearby values share one cached instance and its warm WebSocket (every new instance pays one
 * connection setup on its first reply).
 * @param x Value.
 * @param grid Grid size (0.1 for stability / style, 0.05 for speed).
 * @returns The rounded value.
 */
function step(x: number, grid: number): number {
  return Number((Math.round(x / grid) * grid).toFixed(2));
}

/**
 * Shift of `stability` / `style` per emotion label at intensity 1 (scaled by intensity). Lower stability = wider
 * emotional range, higher style = more exaggerated delivery (ElevenLabs API docs, voice settings). Aroused labels
 * (anxious, irritated, in pain, embarrassed) lose stability and gain style; sad a little of both; guarded gets flatter.
 * Numbers are a tuning checkpoint (T-CM9 S2.3).
 */
export const EMOTION_SHIFTS: Readonly<Record<EmotionLabel, { stability: number; style: number }>> = {
  calm: { stability: 0, style: 0 },
  anxious: { stability: -0.35, style: 0.4 },
  irritated: { stability: -0.3, style: 0.45 },
  in_pain: { stability: -0.3, style: 0.3 },
  embarrassed: { stability: -0.25, style: 0.25 },
  sad: { stability: -0.15, style: 0.2 },
  relieved: { stability: -0.05, style: 0.1 },
  guarded: { stability: 0.1, style: -0.05 },
};

/** Neutral baseline (calm, or no emotion yet). ElevenLabs' defaults are stability 0.5 / similarity 0.75 / style 0. */
const BASE_STABILITY = 0.6;
const BASE_STYLE = 0.1;

/**
 * Map the reply's emotion and speed to ElevenLabs voice settings. Pure. `speed` is `reply.tts.speed` as is (the
 * VoiceStyler already shifted it by affect) and is not shifted again, only clamped.
 * @param emotion Emotion label + intensity of the reply (`EncounterReply.emotion`), or undefined (neutral baseline).
 * @param speed TTS speed (OpenAI scale, 1 = normal).
 * @returns Voice settings: stability 0.2–0.8 and style 0–0.6 (0.1 grid), similarity_boost 0.75, speed 0.7–1.2 (0.05 grid).
 */
export function voiceSettingsFor(
  emotion: { label: EmotionLabel; intensity: number } | undefined,
  speed: number,
): elevenlabs.VoiceSettings {
  const shift = (emotion && Object.hasOwn(EMOTION_SHIFTS, emotion.label) ? EMOTION_SHIFTS[emotion.label] : undefined) ?? { stability: 0, style: 0 };
  const k = clamp(emotion && Number.isFinite(emotion.intensity) ? emotion.intensity : 0, 0, 1);
  return {
    stability: step(clamp(BASE_STABILITY + shift.stability * k, 0.2, 0.8), 0.1),
    similarity_boost: 0.75,
    style: step(clamp(BASE_STYLE + shift.style * k, 0, 0.6), 0.1),
    speed: step(clamp(Number.isFinite(speed) ? speed : 1, ELEVEN_SPEED_MIN, ELEVEN_SPEED_MAX), 0.05),
  };
}

/**
 * ElevenLabs TTS adapter: one plain `elevenlabs.TTS` per (voice, voice settings); `forReply` streams it (WebSocket),
 * `forSegment` calls `synthesize` per sentence on the same cached instance. Aborts are filtered by
 * `createVoiceProviders` (`quietAborts.ts`, #3).
 * @param env Environment: `ELEVEN_API_KEY` (required), `ELEVEN_VOICE_ID` (optional override).
 * @param model ElevenLabs model id (`ELEVEN_MODEL`, default {@link DEFAULT_ELEVEN_MODEL}).
 * @returns The adapter.
 * @throws Error when `ELEVEN_API_KEY` is missing.
 */
export function elevenlabsTts(env: Record<string, string | undefined>, model: string): TtsAdapter {
  const apiKey = env.ELEVEN_API_KEY?.trim();
  if (!apiKey) throw new Error("TTS_PROVIDER=elevenlabs needs ELEVEN_API_KEY (or set TTS_PROVIDER=openai)");
  const cache = new Map<string, lkTts.TTS>();
  /**
   * Cached instance for this reply's voice and settings.
   * @param reply The reply's TTS settings and emotion.
   * @param voice The persona's voice profile.
   * @returns The ElevenLabs TTS.
   */
  const instance = (reply: TtsReplyInput, voice: VoiceProfile): lkTts.TTS => {
    const voiceId = elevenVoiceId(reply.tts.voice || voice.ttsVoice, env);
    const voiceSettings = voiceSettingsFor(reply.emotion, reply.tts.speed);
    const key = JSON.stringify([voiceId, voiceSettings]);
    let hit = cache.get(key);
    if (!hit) {
      // Dropped instances are not closed (one may still be speaking); ElevenLabs closes idle sockets after 180 s.
      if (cache.size >= MAX_CACHE) cache.clear();
      hit = new elevenlabs.TTS({ apiKey, voiceId, model, voiceSettings, language: "en" });
      cache.set(key, hit);
    }
    return hit;
  };
  return {
    forReply: (reply, voice) => instance(reply, voice),
    // Per-sentence instructions have no ElevenLabs equivalent: the sentence gets the reply's settings.
    forSegment: (reply, _instructions, voice) => instance(reply, voice),
  };
}
