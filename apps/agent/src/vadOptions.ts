/**
 * Env-tunable voice activity detection (#98). Defaults are the plugins' own 1.11.0 defaults, so an unset env changes
 * nothing; invalid values warn and use the default (like `ENDPOINT_FLOOR_MS`), so a typo never stops the worker.
 */
import type * as silero from "@livekit/agents-plugin-silero";

/** Options of `silero.VAD.load` (the plugin's `VADOptions` type is not exported from its index). */
type SileroLoadOptions = NonNullable<Parameters<typeof silero.VAD.load>[0]>;

/** Bounds and default of one numeric env switch. */
export interface NumberEnvSpec {
  def: number;
  min: number;
  max: number;
  /** Only whole numbers are valid. */
  integer?: boolean;
}

/**
 * Read one optional numeric env switch within bounds.
 * @param env Environment.
 * @param name Variable name (for the lookup and the warning).
 * @param spec Default, inclusive bounds, integer-only flag.
 * @returns The value, or `spec.def` when unset or invalid (with a warning).
 */
export function readNumberEnv(env: Record<string, string | undefined>, name: string, spec: NumberEnvSpec): number {
  const raw = env[name]?.trim();
  if (!raw) return spec.def;
  const n = Number(raw);
  const shape = spec.integer ? /^\d+$/ : /^\d+(\.\d+)?$|^\.\d+$/;
  if (!shape.test(raw) || !Number.isFinite(n) || n < spec.min || n > spec.max) {
    const kind = spec.integer ? "an integer" : "a number";
    console.warn(`Invalid ${name}; expected ${kind} from ${spec.min} to ${spec.max}. Using default ${spec.def}.`);
    return spec.def;
  }
  return n;
}

/** Silero speech probability that starts speech (`activationThreshold`, plugin default 0.5). */
export const VAD_ACTIVATION_THRESHOLD: NumberEnvSpec = { def: 0.5, min: 0.1, max: 0.95 };
/** Speech needed before speech starts, ms (`minSpeechDuration`, plugin default 50). */
export const VAD_MIN_SPEECH_MS: NumberEnvSpec = { def: 50, min: 0, max: 1000, integer: true };
/** Silence that ends speech, ms (`minSilenceDuration`, plugin default 550). */
export const VAD_MIN_SILENCE_MS: NumberEnvSpec = { def: 550, min: 100, max: 3000, integer: true };

/**
 * Silero VAD options from the environment (passed to `silero.VAD.load` in prewarm). A higher activation threshold or
 * minimum speech duration makes noise less likely to count as speech (barge-in, user turn start); a longer minimum
 * silence ends turns later. They do not decide what the OpenAI STT transcribes (that is its own server VAD,
 * `STT_VAD_THRESHOLD`).
 * @param env Environment (`VAD_ACTIVATION_THRESHOLD` 0.1–0.95, `VAD_MIN_SPEECH_MS` 0–1000, `VAD_MIN_SILENCE_MS`
 *   100–3000).
 * @returns Partial options; every field is set (the plugin defaults when unset).
 */
export function sileroVadOptions(
  env: Record<string, string | undefined>,
): Required<Pick<SileroLoadOptions, "activationThreshold" | "minSpeechDuration" | "minSilenceDuration">> {
  return {
    activationThreshold: readNumberEnv(env, "VAD_ACTIVATION_THRESHOLD", VAD_ACTIVATION_THRESHOLD),
    minSpeechDuration: readNumberEnv(env, "VAD_MIN_SPEECH_MS", VAD_MIN_SPEECH_MS),
    minSilenceDuration: readNumberEnv(env, "VAD_MIN_SILENCE_MS", VAD_MIN_SILENCE_MS),
  };
}
