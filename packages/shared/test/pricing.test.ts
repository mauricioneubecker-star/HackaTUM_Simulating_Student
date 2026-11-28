/** Shared price table and `priceUsage` (T-CM41, #72). */
import { describe, expect, it } from "vitest";
import { minutesFromMs, priceUsage, tokensFromChars, ttsAudioTokensFromMs } from "../src/index.js";

describe("priceUsage (#72)", () => {
  it("prices uncached, cached and output tokens per 1M", () => {
    expect(priceUsage({ model: "gpt-5.4-mini", inputTokens: 1e6, cachedTokens: 5e5, outputTokens: 1e5 })).toBeCloseTo(0.8625);
  });
  it("prices gpt-5.4, the stronger slow-brain model (#105)", () => {
    expect(priceUsage({ model: "gpt-5.4", inputTokens: 1e6, cachedTokens: 5e5, outputTokens: 1e5 })).toBeCloseTo(0.5 * 2.5 + 0.5 * 0.25 + 1.5);
  });
  it("prices STT per audio minute", () => {
    expect(priceUsage({ model: "gpt-4o-transcribe", audioMinutes: 10 })).toBeCloseTo(0.06);
  });
  it("prices TTS text input and audio output tokens", () => {
    expect(priceUsage({ model: "gpt-4o-mini-tts", inputTokens: 1e6, audioOutputTokens: 1e5 })).toBeCloseTo(1.8);
  });
  it("prices realtime audio input at the audio rate", () => {
    // 1M in of which 0.5M audio: 0.5 x 4 + 0.5 x 32 = 18
    expect(priceUsage({ model: "gpt-realtime", inputTokens: 1e6, audioInputTokens: 5e5 })).toBeCloseTo(18);
  });
  it("usd overrides; free models cost 0; unknown models fail loudly", () => {
    expect(priceUsage({ model: "whatever", usd: 0.12 })).toBe(0.12);
    expect(priceUsage({ model: "replay", inputTokens: 5 })).toBe(0);
    expect(() => priceUsage({ model: "gpt-9" })).toThrow(/no price/);
  });
});

describe("unit conversions (#72)", () => {
  it("converts characters, milliseconds and TTS duration", () => {
    expect(tokensFromChars(10)).toBe(3);
    expect(minutesFromMs(90000)).toBe(1.5);
    expect(ttsAudioTokensFromMs(60000)).toBe(1250);
  });
});
