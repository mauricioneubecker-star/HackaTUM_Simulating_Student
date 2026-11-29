import { tts as lkTts } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import type { PatientReply, VoiceProfile } from "@vip/shared";
import { z } from "zod";
import { readNumberEnv } from "../vadOptions.js";
import type { SttFactory, TtsAdapter } from "./types.js";

/**
 * OpenAI TTS voices for gpt-4o-mini-tts. The plugin's `TTSVoices` type (1.11) lists the first ten; the speech API also
 * accepts verse, marin and cedar, and OpenAI recommends marin / cedar "for best quality" (#75; developers.openai.com
 * /api/docs/guides/text-to-speech, read 2026-11-28). The plugin passes the name through unchanged.
 */
const OPENAI_VOICES = [
  "alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse", "marin", "cedar",
] as const;
const voiceSchema = z.enum(OPENAI_VOICES);
/** The plugin's constructor type for `voice` (narrower than the API, see OPENAI_VOICES). */
type PluginVoice = NonNullable<ConstructorParameters<typeof openai.TTS>[0]>["voice"];

/** Max cached TTS instances per adapter (voice x instructions x speed combinations are few). */
const MAX_CACHE = 64;

/**
 * Validate a voice name against the OpenAI voice list.
 * @param voice Voice name from the persona.
 * @returns The voice typed as the plugin's `TTSVoices`.
 * @throws Error naming the bad voice and the allowed ones.
 */
export function parseOpenAiVoice(voice: string): (typeof OPENAI_VOICES)[number] {
  const parsed = voiceSchema.safeParse(voice);
  if (!parsed.success) {
    throw new Error(`Invalid OpenAI ttsVoiceId "${voice}"; expected one of: ${OPENAI_VOICES.join(", ")}`);
  }
  return parsed.data;
}

/**
 * OpenAI TTS adapter: one instance per (voice, instructions, speed) because the plugin only reads
 * `instructions` at construction. Wrapped in a `StreamAdapter` since OpenAI TTS is non-streaming.
 * An interrupted reply aborts its request; the SDK rejects with `APIUserAbortError` (name "Error"), which the plugin
 * 1.11.0 does not recognise as an abort, so LiveKit emits it as a non-recoverable `tts_error`. `createVoiceProviders`
 * filters that for every provider (`quietAborts.ts`, #3).
 * @param env Environment (`OPENAI_API_KEY`).
 * @param model TTS model name.
 * @returns The adapter.
 */
export function openaiTts(env: Record<string, string | undefined>, model: string): TtsAdapter {
  const cache = new Map<string, lkTts.TTS>();
  /** Per-sentence instances (plain `openai.TTS`, no StreamAdapter), same key scheme as `cache`. */
  const segCache = new Map<string, lkTts.TTS>();
  return {
    forReply(reply: { tts: PatientReply["tts"] }, voice: VoiceProfile): lkTts.TTS {
      const v = parseOpenAiVoice(reply.tts.voice || voice.ttsVoice);
      const { instructions, speed } = reply.tts;
      const key = JSON.stringify([v, instructions, speed]);
      let hit = cache.get(key);
      if (!hit) {
        if (cache.size >= MAX_CACHE) cache.clear();
        hit = new lkTts.StreamAdapter(
          new openai.TTS({ model, voice: v as PluginVoice, speed, instructions, apiKey: env.OPENAI_API_KEY }),
        );
        cache.set(key, hit);
      }
      return hit;
    },
    forSegment(reply: { tts: PatientReply["tts"] }, instructions: string, voice: VoiceProfile): lkTts.TTS {
      const v = parseOpenAiVoice(reply.tts.voice || voice.ttsVoice);
      const { speed } = reply.tts;
      const key = JSON.stringify([v, instructions, speed]);
      let hit = segCache.get(key);
      if (!hit) {
        if (segCache.size >= MAX_CACHE) segCache.clear();
        hit = new openai.TTS({ model, voice: v as PluginVoice, speed, instructions, apiKey: env.OPENAI_API_KEY });
        segCache.set(key, hit);
      }
      return hit;
    },
  };
}

/** Options of `openai.STT` this agent sets from the environment. */
type PluginSttOptions = NonNullable<ConstructorParameters<typeof openai.STT>[0]>;

/**
 * Transcription prompt for `STT_PROMPT=1`/`on` (gpt-4o-transcribe takes free text, #98). Opt-in only: on near-silence
 * the model echoed it as a student turn (live finding 2026-11-28), so the default is no prompt.
 */
export const DEFAULT_STT_PROMPT =
  "A medical student takes a patient's history in a doctor's office: chest pain, cough, fever, breathing, " +
  "medication, allergies, smoking, alcohol, family history, work, sleep, diet.";

/**
 * The plugin's own server-VAD settings for non-realtime-only models (`DEFAULT_REALTIME_TURN_DETECTION` in
 * @livekit/agents-plugin-openai 1.11.0 `dist/stt.js`, not exported). Passing `turnDetection` replaces them whole, so
 * an override of the threshold keeps the other two.
 */
const PLUGIN_SERVER_VAD = { threshold: 0.5, prefix_padding_ms: 600, silence_duration_ms: 350 } as const;

/**
 * The active STT prompt: off unless `STT_PROMPT` opts in (#98).
 * @param env Environment (`STT_PROMPT`: unset/empty/`off`/`0`/`false` = none; `1`/`on`/`true` = default prompt; else custom text).
 * @returns The prompt text, or undefined for none.
 */
export function sttPrompt(env: Record<string, string | undefined>): string | undefined {
  const raw = env.STT_PROMPT?.trim();
  if (!raw || ["off", "0", "false"].includes(raw.toLowerCase())) return undefined;
  if (["1", "on", "true"].includes(raw.toLowerCase())) return DEFAULT_STT_PROMPT;
  return raw;
}

/**
 * STT options from the environment (#98): language "en", input noise reduction, an opt-in domain prompt and the OpenAI
 * server-VAD threshold (decides which audio gets transcribed; higher = louder audio needed, helps in noisy rooms).
 * Invalid values warn and use the default, so a typo never stops a session.
 * @param env Environment: `STT_NOISE_REDUCTION` = `near_field` (default, headset / close mic) | `far_field` (laptop or
 *   room mic) | `off`; `STT_PROMPT` = unset/`off` = none (default), `1`/`on` = {@link DEFAULT_STT_PROMPT}, other text = custom prompt;
 *   `STT_VAD_THRESHOLD` = 0.0–1.0 (unset = the plugin's server VAD, threshold 0.5);
 *   `STT_VAD_SILENCE_MS` = 100–1000 (server-VAD silence before the transcript is committed; unset = 350).
 * @param model STT model name (no prompt for `gpt-realtime-whisper`, which rejects one).
 * @returns Options to spread into `new openai.STT(...)`.
 */
export function openaiSttOptions(
  env: Record<string, string | undefined>,
  model = "gpt-4o-transcribe",
): Pick<PluginSttOptions, "language" | "noiseReductionType" | "prompt" | "turnDetection"> {
  const opts: Pick<PluginSttOptions, "language" | "noiseReductionType" | "prompt" | "turnDetection"> = { language: "en" };
  const nr = env.STT_NOISE_REDUCTION?.trim().toLowerCase() || "near_field";
  if (nr === "near_field" || nr === "far_field") opts.noiseReductionType = nr;
  else if (nr !== "off") {
    console.warn("Invalid STT_NOISE_REDUCTION; expected near_field, far_field or off. Using default near_field.");
    opts.noiseReductionType = "near_field";
  }
  const prompt = sttPrompt(env);
  if (prompt && !model.startsWith("gpt-realtime-whisper")) opts.prompt = prompt;
  if (env.STT_VAD_THRESHOLD?.trim() || env.STT_VAD_SILENCE_MS?.trim()) {
    const threshold = readNumberEnv(env, "STT_VAD_THRESHOLD", { def: PLUGIN_SERVER_VAD.threshold, min: 0, max: 1 });
    const silence = readNumberEnv(env, "STT_VAD_SILENCE_MS", { def: PLUGIN_SERVER_VAD.silence_duration_ms, min: 100, max: 1000, integer: true });
    opts.turnDetection = { type: "server_vad", ...PLUGIN_SERVER_VAD, threshold, silence_duration_ms: silence };
  }
  return opts;
}

/**
 * OpenAI STT factory.
 * @param env Environment (`OPENAI_API_KEY`; `STT_NOISE_REDUCTION`, `STT_PROMPT`, `STT_VAD_THRESHOLD`, see
 *   {@link openaiSttOptions}).
 * @param model STT model name.
 * @returns A factory creating a new `openai.STT` per call.
 */
export function openaiStt(env: Record<string, string | undefined>, model: string): SttFactory {
  const opts = openaiSttOptions(env, model);
  return () => new openai.STT({ model, apiKey: env.OPENAI_API_KEY, ...opts });
}

/**
 * Placeholder LLM for `AgentSession`: LiveKit requires one, but `PatientAgent.llmNode` is overridden and never
 * calls it (the engine produces the words). Kept here so `@livekit/agents-plugin-openai` stays inside providers/
 * (D-CM13). Not gpt-4.1-mini (D-CM17: shut down Jan 2027).
 * @param env Environment (`OPENAI_API_KEY`; a dummy is fine since it is never called).
 * @returns An OpenAI LLM instance that is never used.
 */
export function openaiPlaceholderLlm(env: Record<string, string | undefined>): openai.LLM {
  return new openai.LLM({ model: "gpt-4o-mini", apiKey: env.OPENAI_API_KEY ?? "unused-placeholder" });
}
