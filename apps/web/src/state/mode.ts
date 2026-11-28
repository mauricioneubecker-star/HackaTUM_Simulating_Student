/**
 * Interview mode choice of the picker: voice is the default when the voice UI is enabled and the
 * server can run voice (`HealthResponse.voice`), text otherwise.
 */
import type { HealthResponse, SessionMode } from "@vip/shared";
import { VOICE_UI_ENABLED } from "../voice/flags.js";

/**
 * How the picker offers voice: `hidden` (voice UI off: no mode choice, as before voice existed),
 * `unavailable` (text only, with one hint line), `available` (Voice / Text choice).
 */
export type VoiceOffer = "hidden" | "unavailable" | "available";

/**
 * Decide how the picker offers voice.
 * @param health Health response, or null if unknown.
 * @param enabled Whether the voice UI is enabled (default: VOICE_UI_ENABLED).
 * @returns The offer.
 */
export function voiceOffer(health: HealthResponse | null, enabled: boolean = VOICE_UI_ENABLED): VoiceOffer {
  if (!enabled) return "hidden";
  return health?.voice === true ? "available" : "unavailable";
}

/**
 * The preselected interview mode.
 * @param health Health response, or null if unknown.
 * @param replay Whether the dev voice replay runs (it always needs voice).
 * @param enabled Whether the voice UI is enabled (default: VOICE_UI_ENABLED).
 * @returns "voice" when voice is offered and available, or for the replay; "text" otherwise.
 */
export function defaultMode(
  health: HealthResponse | null,
  replay: boolean,
  enabled: boolean = VOICE_UI_ENABLED,
): SessionMode {
  return voiceOffer(health, enabled) === "available" || replay ? "voice" : "text";
}
