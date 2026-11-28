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

/**
 * Map a persona timing profile to LiveKit turn handling (units: ms): VAD interruption with the
 * persona's minimum speech duration, fixed endpointing delays, preemptive generation off (the
 * engine call in `llmNode` must not be speculative).
 * @param t Persona timing profile.
 * @param _env Environment (reserved for overrides).
 * @returns Partial turn-handling options (no `turnDetection`; see `makeTurnDetector`).
 */
export function timingToTurnHandling(
  t: TurnTimingProfile,
  _env: Record<string, string | undefined> = {},
): VipTurnHandling {
  return {
    interruption: { mode: "vad", minDuration: t.minInterruptionMs },
    endpointing: { mode: "fixed", minDelay: t.minEndpointingMs, maxDelay: t.maxEndpointingMs },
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
