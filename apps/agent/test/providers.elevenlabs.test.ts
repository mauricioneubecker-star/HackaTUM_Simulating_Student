/** ElevenLabs TTS adapter (#75, D-CM43). No network: the plugin's TTS class is replaced by a recording fake. */
import { EventEmitter } from "node:events";
import type { VoiceProfile } from "@vip/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Constructor options of every fake ElevenLabs TTS built (in order). */
const built: Record<string, unknown>[] = [];

vi.mock("@livekit/agents-plugin-elevenlabs", () => ({
  /** Recording stand-in for `elevenlabs.TTS` (an EventEmitter, like LiveKit's TTS, so quietAborts can wrap it). */
  TTS: class extends EventEmitter {
    /** @param opts Constructor options, recorded. */
    constructor(public readonly opts: Record<string, unknown>) {
      super();
      built.push(opts);
    }
  },
}));

const { createVoiceProviders } = await import("../src/providers/index.js");
const { ELEVEN_VOICES, EMOTION_SHIFTS, elevenVoiceId, voiceSettingsFor } = await import("../src/providers/elevenlabs.js");

const env = { TTS_PROVIDER: "elevenlabs", ELEVEN_API_KEY: "test-key" };
const voice: VoiceProfile = { ttsVoice: "cedar", baseInstructions: "", allowedTags: [], speed: 1 };
const reply = (o: { voice?: string; speed?: number; label?: "calm" | "anxious" | "sad"; intensity?: number; instructions?: string } = {}) => ({
  tts: { voice: o.voice ?? "cedar", instructions: o.instructions ?? "calm", speed: o.speed ?? 1 },
  ...(o.label ? { emotion: { label: o.label, intensity: o.intensity ?? 1 } } : {}),
});

beforeEach(() => {
  built.length = 0;
});

describe("ElevenLabs provider selection (#75)", () => {
  it("TTS_PROVIDER=elevenlabs builds it with ELEVEN_MODEL (default eleven_flash_v2_5), ignoring TTS_MODEL", () => {
    expect(createVoiceProviders({ ...env, TTS_MODEL: "gpt-4o-mini-tts" }).ttsModel).toBe("eleven_flash_v2_5");
    expect(createVoiceProviders({ ...env, ELEVEN_MODEL: "eleven_turbo_v2_5" }).ttsModel).toBe("eleven_turbo_v2_5");
  });

  it("openai stays the default", () => {
    expect(createVoiceProviders({ OPENAI_API_KEY: "x", ELEVEN_API_KEY: "y" }).ttsModel).toBe("gpt-4o-mini-tts");
  });

  it("a missing ELEVEN_API_KEY is a clear error at provider creation", () => {
    expect(() => createVoiceProviders({ TTS_PROVIDER: "elevenlabs" })).toThrow(/TTS_PROVIDER=elevenlabs needs ELEVEN_API_KEY/);
    expect(() => createVoiceProviders({ TTS_PROVIDER: "elevenlabs", ELEVEN_API_KEY: "  " })).toThrow(/ELEVEN_API_KEY/);
  });
});

describe("ElevenLabs adapter (#75)", () => {
  it("constructs the plugin TTS with key, mapped voice, model, settings and language; no instructions sent", () => {
    const { tts } = createVoiceProviders({ ...env, ELEVEN_MODEL: "eleven_turbo_v2_5" });
    tts.forReply(reply({ label: "anxious", intensity: 1, speed: 1.1 }), voice);
    expect(built).toHaveLength(1);
    expect(built[0]).toEqual({
      apiKey: "test-key",
      voiceId: ELEVEN_VOICES.cedar,
      model: "eleven_turbo_v2_5",
      voiceSettings: { stability: 0.3, similarity_boost: 0.75, style: 0.5, speed: 1.1 },
      language: "en",
    });
    expect(JSON.stringify(built[0])).not.toContain("calm"); // instructions text never reaches ElevenLabs
  });

  it("caches by voice and settings; forSegment shares the instances and ignores per-sentence instructions", () => {
    const { tts } = createVoiceProviders(env);
    const a = tts.forReply(reply({ label: "anxious" }), voice);
    expect(tts.forReply(reply({ label: "anxious", instructions: "other" }), voice)).toBe(a);
    expect(tts.forSegment!(reply({ label: "anxious" }), "Include an audible sigh.", voice)).toBe(a);
    expect(tts.forReply(reply({ label: "sad" }), voice)).not.toBe(a);
    expect(tts.forReply(reply({ label: "anxious", voice: "marin" }), voice)).not.toBe(a);
    expect(tts.forReply(reply({ label: "anxious", speed: 0.9 }), voice)).not.toBe(a);
    expect(built).toHaveLength(4);
  });

  it("falls back to the persona's voice when the reply has none", () => {
    const { tts } = createVoiceProviders(env);
    tts.forReply(reply({ voice: "" }), { ...voice, ttsVoice: "ballad" });
    expect(built[0]?.voiceId).toBe(ELEVEN_VOICES.ballad);
  });

  it("instances are abort-filtered like every provider's (#3)", () => {
    const { tts } = createVoiceProviders(env);
    const t = tts.forReply(reply(), voice) as unknown as EventEmitter;
    const seen: unknown[] = [];
    t.on("error", (e) => seen.push(e));
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    t.emit("error", { type: "tts_error", error: abort, recoverable: false });
    expect(seen).toEqual([]);
  });
});

describe("elevenVoiceId (#75)", () => {
  it("maps every case voice and every OpenAI voice to a 20-character ElevenLabs id", () => {
    for (const v of ["cedar", "marin", "shimmer", "ballad", "ash", "sage", "alloy", "coral", "nova", "echo", "fable", "onyx", "verse"]) {
      expect(elevenVoiceId(v, {})).toMatch(/^[A-Za-z0-9]{20}$/);
    }
  });

  it("keeps the two personas of a case apart", () => {
    expect(elevenVoiceId("cedar", {})).not.toBe(elevenVoiceId("marin", {})); // angina
    expect(elevenVoiceId("shimmer", {})).not.toBe(elevenVoiceId("ballad", {})); // pneumonia
    expect(elevenVoiceId("ash", {})).not.toBe(elevenVoiceId("sage", {})); // t2dm
  });

  it("ELEVEN_VOICE_ID overrides; a raw ElevenLabs id passes through; anything else is a clear error", () => {
    expect(elevenVoiceId("cedar", { ELEVEN_VOICE_ID: "abcdefghijABCDEFGHIJ" })).toBe("abcdefghijABCDEFGHIJ");
    expect(elevenVoiceId("abcdefghijABCDEFGHIJ", {})).toBe("abcdefghijABCDEFGHIJ");
    expect(() => elevenVoiceId("bogus", {})).toThrow(/No ElevenLabs voice for ttsVoiceId "bogus"/);
    expect(() => elevenVoiceId("toString", {})).toThrow(/No ElevenLabs voice/); // no prototype lookups
  });
});

describe("voiceSettingsFor (#75)", () => {
  it("neutral baseline without emotion or when calm", () => {
    const base = { stability: 0.6, similarity_boost: 0.75, style: 0.1, speed: 1 };
    expect(voiceSettingsFor(undefined, 1)).toEqual(base);
    expect(voiceSettingsFor({ label: "calm", intensity: 1 }, 1)).toEqual(base);
  });

  it("aroused emotions lower stability and raise style, scaled by intensity", () => {
    const weak = voiceSettingsFor({ label: "anxious", intensity: 0.3 }, 1);
    const strong = voiceSettingsFor({ label: "anxious", intensity: 1 }, 1);
    expect(strong.stability).toBeLessThan(weak.stability);
    expect(strong.style!).toBeGreaterThan(weak.style!);
    expect(voiceSettingsFor({ label: "guarded", intensity: 1 }, 1).stability).toBeGreaterThan(0.6);
  });

  it("clamps every field to its range for every label and extreme inputs", () => {
    const labels = Object.keys(EMOTION_SHIFTS) as (keyof typeof EMOTION_SHIFTS)[];
    for (const label of labels) {
      for (const intensity of [-1, 0, 0.5, 1, 5, Number.NaN]) {
        for (const speed of [0, 0.5, 0.85, 1.2, 3, Number.NaN]) {
          const s = voiceSettingsFor({ label, intensity }, speed);
          expect(s.stability).toBeGreaterThanOrEqual(0.2);
          expect(s.stability).toBeLessThanOrEqual(0.8);
          expect(s.style!).toBeGreaterThanOrEqual(0);
          expect(s.style!).toBeLessThanOrEqual(0.6);
          expect(s.speed!).toBeGreaterThanOrEqual(0.7);
          expect(s.speed!).toBeLessThanOrEqual(1.2);
        }
      }
    }
    expect(voiceSettingsFor(undefined, 0.5).speed).toBe(0.7);
    expect(voiceSettingsFor(undefined, 1.5).speed).toBe(1.2);
    expect(voiceSettingsFor(undefined, Number.NaN).speed).toBe(1);
  });

  it("quantizes (0.1 / speed 0.05) so nearby affect shares one cached instance and its warm connection", () => {
    expect(voiceSettingsFor({ label: "anxious", intensity: 0.51 }, 1.01)).toEqual(voiceSettingsFor({ label: "anxious", intensity: 0.52 }, 1.02));
  });
});
