/**
 * Provider-independent abort filter (#3): applied by `createVoiceProviders` to every TTS instance an adapter returns (`forReply` and `forSegment`)
 * and every STT instance a factory builds, whatever the provider.
 *
 * Why at the provider seam: LiveKit 1.11 turns any error a TTS stream fails with into a `tts_error` with
 * `recoverable: false` (`tts/tts.js`, `_mainTaskImpl`, no aborted-check yet, AJS-186), also when the request was only
 * aborted because the reply was interrupted (OpenAI: the SDK's `APIUserAbortError`). For the session TTS LiveKit
 * forwards it to `AgentSession._onError`, which closes the session after more than `maxUnrecoverableErrors` (3)
 * `tts_error`s; a non-APIError `stt_error` closes it at once. Filtering the instance's own `error` events keeps aborts
 * away from every listener (the session's `onModelError`, `PatientAgent.watchTts`).
 *
 * STT in LiveKit 1.11 does not raise aborts this way (`SpeechStream.mainTask` returns quietly when its own signal
 * aborted; the VAD `StreamAdapter` logs failed `recognize` calls instead of emitting them); it is filtered too, so a
 * future provider cannot reintroduce the problem.
 */
import type { stt, tts } from "@livekit/agents";
import { isAbortError } from "../abort.js";
import { debugLog } from "../debugLog.js";
import type { SttFactory, TtsAdapter } from "./types.js";

/** Marks an instance whose `emit` is already filtered (adapters cache and return the same instance many times). */
const FILTERED = Symbol.for("vip.quietAborts");

/** The emitter surface the filter needs (LiveKit's TTS / STT are Node EventEmitters). */
interface Emitter {
  emit(event: string | symbol, ...args: unknown[]): boolean;
}

/**
 * Drop `error` events whose error is an abort (logged at debug level) from one TTS / STT instance; every other event
 * passes unchanged. Patches the instance in place (identity is kept, e.g. for `PatientAgent`'s session-TTS check) and
 * is idempotent.
 * @param emitter The TTS or STT instance.
 * @param kind "tts" or "stt" (for the log line).
 * @returns The same instance.
 */
export function quietAborts<T extends tts.TTS | stt.STT>(emitter: T, kind: "tts" | "stt"): T {
  const target = emitter as unknown as Emitter & { [FILTERED]?: true };
  if (target[FILTERED]) return emitter;
  const original = target.emit.bind(target);
  Object.defineProperty(target, "emit", {
    configurable: true,
    writable: true,
    value: (event: string | symbol, ...args: unknown[]): boolean => {
      if (event === "error" && isAbortError(args[0])) {
        debugLog(`${kind} request aborted (interruption), not an error`, { error: String((args[0] as { error?: unknown }).error) });
        return false;
      }
      return original(event, ...args);
    },
  });
  Object.defineProperty(target, FILTERED, { value: true });
  return emitter;
}

/**
 * Wrap a TTS adapter so every instance it returns has the abort filter.
 * @param adapter Provider adapter.
 * @returns The filtered adapter.
 */
export function quietTtsAdapter(adapter: TtsAdapter): TtsAdapter {
  const { forSegment } = adapter;
  return {
    forReply: (reply, voice) => quietAborts(adapter.forReply(reply, voice), "tts"),
    // Only present when the provider has it: the agent falls back to `forReply` otherwise.
    ...(forSegment
      ? { forSegment: (reply, instructions, voice) => quietAborts(forSegment.call(adapter, reply, instructions, voice), "tts") }
      : {}),
  };
}

/**
 * Wrap an STT factory so every instance it builds has the abort filter.
 * @param factory Provider factory.
 * @returns The filtered factory.
 */
export function quietSttFactory(factory: SttFactory): SttFactory {
  return () => quietAborts(factory(), "stt");
}
