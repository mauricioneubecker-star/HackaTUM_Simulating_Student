import { InferenceRunner, inference, type voice } from "@livekit/agents";
import * as livekit from "@livekit/agents-plugin-livekit";
import type { TurnTimingProfile } from "@vip/shared";

/** Which end-of-turn detector to use. */
export type TurnDetectorKind = "text" | "audio";

/** The 1.11 `TurnHandlingOptions` subset this agent sets (all durations in ms). */
export type VipTurnHandling = Pick<
  NonNullable<voice.AgentSessionOptions["turnHandling"]>,
  "endpointing" | "interruption" | "preemptiveGeneration"
>;

const DEFAULT_ENDPOINT_FLOOR_MS = 300;
const MIN_ENDPOINT_FLOOR_MS = 200;
const MAX_ENDPOINT_FLOOR_MS = 5000;

/** Read the optional decimal-ms floor; a bad override must not prevent a session from starting. */
function endpointFloorMs(env: Record<string, string | undefined>): number {
  const raw = env.ENDPOINT_FLOOR_MS?.trim();
  if (!raw) return DEFAULT_ENDPOINT_FLOOR_MS;
  const floor = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(floor) || floor < MIN_ENDPOINT_FLOOR_MS || floor > MAX_ENDPOINT_FLOOR_MS) {
    console.warn("Invalid ENDPOINT_FLOOR_MS; expected a decimal integer from 200 to 5000 ms. Using default 300 ms.");
    return DEFAULT_ENDPOINT_FLOOR_MS;
  }
  return floor;
}

/**
 * Read the optional `MAX_ENDPOINTING_MS_CAP` (T-CM109, D-CM92): an upper bound on every persona's
 * `maxEndpointingMs`, the longest wait for an unfinished-looking turn. Unset = no cap (presets unchanged).
 * @param env Environment.
 * @returns The cap in ms, or undefined when unset or invalid (invalid values warn; a typo must not stop a session).
 */
export function maxEndpointingCapMs(env: Record<string, string | undefined>): number | undefined {
  const raw = env.MAX_ENDPOINTING_MS_CAP?.trim();
  if (!raw) return undefined;
  const cap = Number(raw);
  if (!/^\d+$/.test(raw) || cap < 500 || cap > 10000) {
    console.warn("Invalid MAX_ENDPOINTING_MS_CAP; expected a decimal integer from 500 to 10000 ms. No cap applied.");
    return undefined;
  }
  return cap;
}

/** Words an interruption needs (STT on) unless `INTERRUPTION_MIN_WORDS` says otherwise (#58: hall noise, "mhm"). */
export const DEFAULT_INTERRUPTION_MIN_WORDS = 2;
const MAX_INTERRUPTION_MIN_WORDS = 5;
/** Silence after a false interruption before the patient resumes (LiveKit 1.11 default, set explicitly, ms). */
export const FALSE_INTERRUPTION_TIMEOUT_MS = 2000;

/** Read the optional minimum interruption word count; a bad override must not prevent a session from starting. */
function interruptionMinWords(env: Record<string, string | undefined>): number {
  const raw = env.INTERRUPTION_MIN_WORDS?.trim();
  if (!raw) return DEFAULT_INTERRUPTION_MIN_WORDS;
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_INTERRUPTION_MIN_WORDS) {
    console.warn("Invalid INTERRUPTION_MIN_WORDS; expected a decimal integer from 0 to 5. Using default 2.");
    return DEFAULT_INTERRUPTION_MIN_WORDS;
  }
  return Number(raw);
}

/**
 * Map a persona timing profile to LiveKit turn handling (units: ms): VAD interruption with the
 * persona's minimum speech duration and at least `minWords` transcribed words (#58: a lone noise word or "mhm"
 * neither cuts the patient off nor becomes a student turn while the patient speaks; LiveKit applies it only with
 * STT on), false-interruption resume after 2 s of silence, fixed endpointing delays with a 300 ms default floor,
 * preemptive generation off (the engine call in `llmNode` must not be speculative).
 * @param t Persona timing profile.
 * @param env Environment (`ENDPOINT_FLOOR_MS`, decimal integer 200–5000, default 300; `INTERRUPTION_MIN_WORDS`, integer 0–5,
 *   default 2; `MAX_ENDPOINTING_MS_CAP`, 500–10000, caps the persona's max endpointing wait, never below the
 *   floor, unset = no cap; invalid values warn and use the default).
 * @returns Partial turn-handling options (no `turnDetection`; see `makeTurnDetector`).
 */
export function timingToTurnHandling(
  t: TurnTimingProfile,
  env: Record<string, string | undefined> = {},
): VipTurnHandling {
  const minDelay = Math.max(t.minEndpointingMs, endpointFloorMs(env));
  const cap = maxEndpointingCapMs(env);
  return {
    interruption: {
      mode: "vad",
      minDuration: t.minInterruptionMs,
      minWords: interruptionMinWords(env),
      falseInterruptionTimeout: FALSE_INTERRUPTION_TIMEOUT_MS,
      resumeFalseInterruption: true,
    },
    endpointing: { mode: "fixed", minDelay, maxDelay: Math.max(Math.min(t.maxEndpointingMs, cap ?? Infinity), minDelay) },
    preemptiveGeneration: { enabled: false },
  };
}

/**
 * Read `TURN_DETECTOR` (default "text").
 * @param env Environment.
 * @returns "text" or "audio".
 * @throws Error for any other value.
 */
export function pickTurnDetectorKind(env: Record<string, string | undefined>): TurnDetectorKind {
  const v = env.TURN_DETECTOR || "text";
  if (v !== "text" && v !== "audio") throw new Error(`Unknown TURN_DETECTOR "${v}"; expected "text" or "audio"`);
  return v;
}

/**
 * Build the end-of-turn detector: text = local English model, audio = local `v1-mini` (never cloud `v1`).
 * Needs the model files (`npm run agent:models`, again after every `npm ci`; checked in main.ts, #155) and a job
 * context at run time.
 * @param env Environment.
 * @returns The detector to pass as `turnHandling.turnDetection`.
 */
export function makeTurnDetector(
  env: Record<string, string | undefined>,
): livekit.turnDetector.EnglishModel | inference.TurnDetector {
  return pickTurnDetectorKind(env) === "audio"
    ? new inference.TurnDetector({ version: "v1-mini" })
    : new livekit.turnDetector.EnglishModel();
}

/**
 * Unregister the text EOU runner the agent never uses (multilingual; `makeTurnDetector` builds `EnglishModel`), #164.
 * Importing the plugin registers both runners and the inference process initialises both at worker start. In one
 * process, transformers.js 4.2.0 dedupes in-flight file loads by `repo::filename` without the revision, so the
 * runners can share one tokenizer load and the en runner gets the multilingual tokenizer (every EOU inference then
 * fails: `Gather ... idx=151644`); reproduced once the tokenizer check is answered from disk (#164). Dropping the
 * unused runner removes the race and a ~0.4 GB model load. Switch to `MultilingualModel` → stop calling this.
 * Other plugins' runners are kept.
 * @param registry Runner registry (default `InferenceRunner.registeredRunners` of `@livekit/agents`).
 * @returns The removed inference method names.
 */
export function dropUnusedTurnRunners(
  registry: Record<string, string> = InferenceRunner.registeredRunners,
): string[] {
  const unused = livekit.turnDetector.MultilingualModel.prototype.inferenceMethod();
  if (!(unused in registry)) return [];
  delete registry[unused];
  return [unused];
}
