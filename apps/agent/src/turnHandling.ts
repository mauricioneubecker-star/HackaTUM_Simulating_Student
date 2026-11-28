import { inference, type voice } from "@livekit/agents";
import * as livekit from "@livekit/agents-plugin-livekit";
import type { TurnTimingProfile } from "@vip/shared";

/** Which end-of-turn detector to use. */
export type TurnDetectorKind = "text" | "audio";

/** The 1.11 `TurnHandlingOptions` subset this agent sets (all durations in ms). */
export type VipTurnHandling = Pick<
  NonNullable<voice.AgentSessionOptions["turnHandling"]>,
  "endpointing" | "interruption" | "preemptiveGeneration"
>;

const DEFAULT_ENDPOINT_FLOOR_MS = 500;
const MAX_ENDPOINT_FLOOR_MS = 5000;

/** Read the optional decimal-ms floor; a bad override must not prevent a session from starting. */
function endpointFloorMs(env: Record<string, string | undefined>): number {
  const raw = env.ENDPOINT_FLOOR_MS?.trim();
  if (!raw) return DEFAULT_ENDPOINT_FLOOR_MS;
  const floor = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(floor) || floor < DEFAULT_ENDPOINT_FLOOR_MS || floor > MAX_ENDPOINT_FLOOR_MS) {
    console.warn("Invalid ENDPOINT_FLOOR_MS; expected a decimal integer from 500 to 5000 ms. Using default 500 ms.");
    return DEFAULT_ENDPOINT_FLOOR_MS;
  }
  return floor;
}

/**
 * Map a persona timing profile to LiveKit turn handling (units: ms): VAD interruption with the
 * persona's minimum speech duration, fixed endpointing delays with a 500 ms default floor,
 * preemptive generation off (the engine call in `llmNode` must not be speculative).
 * @param t Persona timing profile.
 * @param env Environment (`ENDPOINT_FLOOR_MS`, decimal integer 500–5000; invalid values warn and use 500).
 * @returns Partial turn-handling options (no `turnDetection`; see `makeTurnDetector`).
 */
export function timingToTurnHandling(
  t: TurnTimingProfile,
  env: Record<string, string | undefined> = {},
): VipTurnHandling {
  const minDelay = Math.max(t.minEndpointingMs, endpointFloorMs(env));
  return {
    interruption: { mode: "vad", minDuration: t.minInterruptionMs },
    endpointing: { mode: "fixed", minDelay, maxDelay: Math.max(t.maxEndpointingMs, minDelay) },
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
 * Needs the model files (`npx livekit-agents download-files`) and a job context at run time.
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
