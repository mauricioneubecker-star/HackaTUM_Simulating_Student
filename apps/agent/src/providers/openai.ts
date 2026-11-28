import { tts as lkTts } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import type { PatientReply, VoiceProfile } from "@vip/shared";
import { z } from "zod";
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

/**
 * OpenAI STT factory.
 * @param env Environment (`OPENAI_API_KEY`).
 * @param model STT model name.
 * @returns A factory creating a new `openai.STT` per call.
 */
export function openaiStt(env: Record<string, string | undefined>, model: string): SttFactory {
  return () => new openai.STT({ model, apiKey: env.OPENAI_API_KEY });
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
