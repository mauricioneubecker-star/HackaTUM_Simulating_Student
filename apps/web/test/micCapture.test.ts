/** #98: microphone capture options (noise suppression etc.; voice isolation only where supported). */
import { describe, expect, it } from "vitest";
import { micCaptureOptions, supportsVoiceIsolation } from "../src/voice/micCapture.js";

describe("micCaptureOptions (#98)", () => {
  it("turns echo cancellation, noise suppression and auto gain on", () => {
    expect(micCaptureOptions({})).toEqual({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  });

  it("adds voiceIsolation only when the browser lists it", () => {
    const withVi = { voiceIsolation: true } as MediaTrackSupportedConstraints;
    expect(micCaptureOptions(withVi)).toMatchObject({ voiceIsolation: true, noiseSuppression: true });
    expect(supportsVoiceIsolation(withVi)).toBe(true);
    expect(supportsVoiceIsolation({ noiseSuppression: true })).toBe(false);
  });

  it("works without navigator.mediaDevices (node test env)", () => {
    expect(() => micCaptureOptions()).not.toThrow();
  });
});
