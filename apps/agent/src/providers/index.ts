import { DEFAULT_ELEVEN_MODEL, elevenlabsTts } from "./elevenlabs.js";
import { openaiPlaceholderLlm, openaiStt, openaiTts } from "./openai.js";
import { quietSttFactory, quietTtsAdapter } from "./quietAborts.js";
import type { SttFactory, TtsAdapter } from "./types.js";

export type { SttFactory, TtsAdapter, TtsReplyInput } from "./types.js";
/** Never-called LLM that LiveKit's AgentSession requires (see openaiPlaceholderLlm). */
export const placeholderLlm = openaiPlaceholderLlm;

type Env = Record<string, string | undefined>;

/** A registered TTS provider: its builder and where its model name comes from. */
interface TtsProvider {
  build: (env: Env, model: string) => TtsAdapter;
  /** Env var holding the model name (ElevenLabs has its own, so a `.env` with `TTS_MODEL=gpt-4o-mini-tts` still works). */
  modelEnv: string;
  defaultModel: string;
}

/** Registered TTS providers (#75, D-CM43: elevenlabs; openai stays the default). */
const TTS_PROVIDERS: Record<string, TtsProvider> = {
  openai: { build: openaiTts, modelEnv: "TTS_MODEL", defaultModel: "gpt-4o-mini-tts" },
  elevenlabs: { build: elevenlabsTts, modelEnv: "ELEVEN_MODEL", defaultModel: DEFAULT_ELEVEN_MODEL },
};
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
 * `TTS_MODEL`/`STT_MODEL`, default gpt-4o-mini-tts / gpt-4o-transcribe; with `TTS_PROVIDER=elevenlabs` the TTS model is
 * `ELEVEN_MODEL`, default eleven_flash_v2_5, and `ELEVEN_API_KEY` is required).
 * @param env Environment variables.
 * Every TTS / STT instance they produce drops abort-type `error` events (`quietAborts.ts`, #3).
 * @returns The TTS adapter, STT factory and the model names (for the turn log).
 * @throws Error for an unknown provider name, or a provider whose key is missing (elevenlabs).
 */
export function createVoiceProviders(env: Env): { tts: TtsAdapter; stt: SttFactory; ttsModel: string; sttModel: string } {
  const ttsProvider = pick("TTS", env.TTS_PROVIDER || "openai", TTS_PROVIDERS);
  const ttsModel = env[ttsProvider.modelEnv] || ttsProvider.defaultModel;
  const sttModel = env.STT_MODEL || "gpt-4o-transcribe";
  // Every provider gets the abort filter: an interrupted request is never a TTS / STT error (#3, quietAborts.ts).
  const tts = quietTtsAdapter(ttsProvider.build(env, ttsModel));
  const stt = quietSttFactory(pick("STT", env.STT_PROVIDER || "openai", STT_PROVIDERS)(env, sttModel));
  return { tts, stt, ttsModel, sttModel };
}
