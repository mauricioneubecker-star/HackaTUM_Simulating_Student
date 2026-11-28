import { openaiPlaceholderLlm, openaiStt, openaiTts } from "./openai.js";
import { quietSttFactory, quietTtsAdapter } from "./quietAborts.js";
import type { SttFactory, TtsAdapter } from "./types.js";

export type { SttFactory, TtsAdapter } from "./types.js";
/** Never-called LLM that LiveKit's AgentSession requires (see openaiPlaceholderLlm). */
export const placeholderLlm = openaiPlaceholderLlm;

type Env = Record<string, string | undefined>;

/** Registered TTS providers (T-CM9 appends "elevenlabs"). */
const TTS_PROVIDERS: Record<string, (env: Env, model: string) => TtsAdapter> = { openai: openaiTts };
/** Registered STT providers. */
const STT_PROVIDERS: Record<string, (env: Env, model: string) => SttFactory> = { openai: openaiStt };

/**
 * Pick a registered provider by name or throw a clear error.
 * @param kind "TTS" or "STT" (for the message).
 * @param name Requested provider name.
 * @param table Registry.
 * @returns The provider builder.
 */
function pick<T>(kind: string, name: string, table: Record<string, T>): T {
  const hit = Object.hasOwn(table, name) ? table[name] : undefined;
  if (!hit) throw new Error(`Unknown ${kind}_PROVIDER "${name}"; known: ${Object.keys(table).join(", ")}`);
  return hit;
}

/**
 * Build the voice providers from the environment (`TTS_PROVIDER`/`STT_PROVIDER`, default openai;
 * `TTS_MODEL`/`STT_MODEL`, default gpt-4o-mini-tts / gpt-4o-transcribe).
 * @param env Environment variables.
 * Every TTS / STT instance they produce drops abort-type `error` events (`quietAborts.ts`, #3).
 * @returns The TTS adapter, STT factory and the model names (for the turn log).
 * @throws Error for an unknown provider name.
 */
export function createVoiceProviders(env: Env): { tts: TtsAdapter; stt: SttFactory; ttsModel: string; sttModel: string } {
  const ttsModel = env.TTS_MODEL || "gpt-4o-mini-tts";
  const sttModel = env.STT_MODEL || "gpt-4o-transcribe";
  // Every provider gets the abort filter: an interrupted request is never a TTS / STT error (#3, quietAborts.ts).
  const tts = quietTtsAdapter(pick("TTS", env.TTS_PROVIDER || "openai", TTS_PROVIDERS)(env, ttsModel));
  const stt = quietSttFactory(pick("STT", env.STT_PROVIDER || "openai", STT_PROVIDERS)(env, sttModel));
  return { tts, stt, ttsModel, sttModel };
}
