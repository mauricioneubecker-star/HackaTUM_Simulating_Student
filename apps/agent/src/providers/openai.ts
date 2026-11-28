import { tts as lkTts } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import type { PatientReply, VoiceProfile } from "@vip/shared";
import { z } from "zod";
import { isAbortError } from "../abort.js";
import type { SttFactory, TtsAdapter } from "./types.js";

/** OpenAI TTS voices accepted by the plugin (`TTSVoices`). */
const OPENAI_VOICES = ["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"] as const;
const voiceSchema = z.enum(OPENAI_VOICES);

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

/** Arguments of a TTS `emit` call for one event. */
type TtsEmitArgs<E extends keyof lkTts.TTSCallbacks> = Parameters<lkTts.TTSCallbacks[E]>;

/**
 * OpenAI TTS whose aborted requests end quietly (#3). When a reply is interrupted, `ttsNode` closes its stream, which
 * aborts the OpenAI request; the SDK rejects with `APIUserAbortError`, the plugin's `ChunkedStream.run` rethrows it
 * (it only swallows `name === "AbortError"`) and LiveKit's `ChunkedStream` (1.11.0 has no aborted-check there yet,
 * AJS-186) emits it as a `tts_error` with `recoverable: false`. For the session TTS LiveKit forwards that to the
 * session's `error` event, which ended the whole encounter on a plain barge-in. Abort errors are dropped here, at the
 * source; every other error is emitted unchanged.
 */
export class QuietAbortOpenAiTts extends openai.TTS {
  /**
   * Emit a TTS event, except an `error` event whose error is an abort (logged at debug level instead).
   * @param event Event name.
   * @param args Event payload.
   * @returns Whether listeners were called (false for a dropped abort).
   */
  override emit<E extends keyof lkTts.TTSCallbacks>(event: E, ...args: TtsEmitArgs<E>): boolean {
    const payload = event === "error" ? (args as TtsEmitArgs<"error">)[0] : undefined;
    if (payload && isAbortError(payload.error)) {
      console.debug(`[vip] tts request aborted (interruption), not an error: ${String(payload.error)}`);
      return false;
    }
    return super.emit(event, ...args);
  }
}

/**
 * OpenAI TTS adapter: one instance per (voice, instructions, speed) because the plugin only reads
 * `instructions` at construction. Wrapped in a `StreamAdapter` since OpenAI TTS is non-streaming.
 * @param env Environment (`OPENAI_API_KEY`).
 * @param model TTS model name.
 * @returns The adapter.
 */
export function openaiTts(env: Record<string, string | undefined>, model: string): TtsAdapter {
  const cache = new Map<string, lkTts.TTS>();
  return {
    forReply(reply: { tts: PatientReply["tts"] }, voice: VoiceProfile): lkTts.TTS {
      const v = parseOpenAiVoice(reply.tts.voice || voice.ttsVoice);
      const { instructions, speed } = reply.tts;
      const key = JSON.stringify([v, instructions, speed]);
      let hit = cache.get(key);
      if (!hit) {
        if (cache.size >= MAX_CACHE) cache.clear();
        hit = new lkTts.StreamAdapter(
          new QuietAbortOpenAiTts({ model, voice: v, speed, instructions, apiKey: env.OPENAI_API_KEY }),
        );
        cache.set(key, hit);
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
