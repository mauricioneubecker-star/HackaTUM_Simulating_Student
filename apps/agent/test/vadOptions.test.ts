/** #98: Silero VAD env mapping (defaults = plugin 1.11.0 defaults; invalid → warn + default). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readNumberEnv, sileroVadOptions } from "../src/vadOptions.js";

afterEach(() => vi.restoreAllMocks());

describe("sileroVadOptions (#98)", () => {
  it("unset env keeps the plugin defaults (0.5, 50 ms, 550 ms)", () => {
    expect(sileroVadOptions({})).toEqual({ activationThreshold: 0.5, minSpeechDuration: 50, minSilenceDuration: 550 });
  });

  it("maps valid overrides", () => {
    expect(
      sileroVadOptions({ VAD_ACTIVATION_THRESHOLD: "0.65", VAD_MIN_SPEECH_MS: "150", VAD_MIN_SILENCE_MS: " 700 " }),
    ).toEqual({ activationThreshold: 0.65, minSpeechDuration: 150, minSilenceDuration: 700 });
  });

  it.each([
    ["VAD_ACTIVATION_THRESHOLD", "0.05"],
    ["VAD_ACTIVATION_THRESHOLD", "1"],
    ["VAD_ACTIVATION_THRESHOLD", "high"],
    ["VAD_ACTIVATION_THRESHOLD", "-0.5"],
    ["VAD_MIN_SPEECH_MS", "1.5"],
    ["VAD_MIN_SPEECH_MS", "5000"],
    ["VAD_MIN_SILENCE_MS", "50"],
    ["VAD_MIN_SILENCE_MS", "1e3"],
  ])("invalid %s=%s warns and uses the default", (name, value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(sileroVadOptions({ [name]: value })).toEqual(sileroVadOptions({}));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Invalid ${name}`));
  });
});

describe("readNumberEnv", () => {
  it("accepts bounds inclusive and decimals with a leading dot", () => {
    const spec = { def: 0.5, min: 0, max: 1 };
    expect(readNumberEnv({ X: "0" }, "X", spec)).toBe(0);
    expect(readNumberEnv({ X: "1" }, "X", spec)).toBe(1);
    expect(readNumberEnv({ X: ".7" }, "X", spec)).toBe(0.7);
  });
});
