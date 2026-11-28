/**
 * Microphone capture options (#98): the browser's own echo cancellation, noise suppression and automatic gain
 * control, set explicitly so the intent is visible and does not depend on livekit-client's defaults (2.25.0 has the
 * same values in `audioDefaults`). `voiceIsolation` (stronger, experimental; replaces noiseSuppression where it works)
 * is asked for only when the browser lists the constraint.
 */
import type { AudioCaptureOptions } from "livekit-client";

/**
 * Whether the browser supports the `voiceIsolation` constraint.
 * @param supported The browser's supported constraints (default `navigator.mediaDevices.getSupportedConstraints()`).
 * @returns True when the constraint is listed as supported.
 */
export function supportsVoiceIsolation(supported?: MediaTrackSupportedConstraints): boolean {
  try {
    const s = supported ?? globalThis.navigator?.mediaDevices?.getSupportedConstraints?.();
    return (s as Record<string, boolean | undefined> | undefined)?.voiceIsolation === true;
  } catch {
    return false;
  }
}

/**
 * Capture options for the student's microphone track.
 * @param supported Supported constraints (tests; default: the browser's).
 * @returns `echoCancellation`, `noiseSuppression`, `autoGainControl` on, plus `voiceIsolation` where supported.
 */
export function micCaptureOptions(supported?: MediaTrackSupportedConstraints): AudioCaptureOptions {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(supportsVoiceIsolation(supported) ? { voiceIsolation: true } : {}),
  };
}
