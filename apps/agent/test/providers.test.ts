import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { VoiceProfile } from "@vip/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVoiceProviders } from "../src/providers/index.js";
import { DEFAULT_STT_PROMPT, openaiSttOptions } from "../src/providers/openai.js";

const env = { OPENAI_API_KEY: "test" };
const voice: VoiceProfile = { ttsVoice: "coral", baseInstructions: "", allowedTags: [], speed: 1 };
const reply = (instructions: string, v = "coral", speed = 1) => ({ tts: { voice: v, instructions, speed } });

/**
 * List .ts files below a directory.
 * @param dir Directory.
 * @returns Absolute file paths.
 */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("createVoiceProviders", () => {
  it("defaults to openai with default models", () => {
    const p = createVoiceProviders(env);
    expect(p.ttsModel).toBe("gpt-4o-mini-tts");
    expect(p.sttModel).toBe("gpt-4o-transcribe");
    expect(typeof p.stt).toBe("function");
  });

  it("honours model overrides", () => {
    const p = createVoiceProviders({ ...env, TTS_MODEL: "a", STT_MODEL: "b" });
    expect([p.ttsModel, p.sttModel]).toEqual(["a", "b"]);
  });

  it("throws on unknown providers", () => {
    expect(() => createVoiceProviders({ ...env, TTS_PROVIDER: "nope" })).toThrow(/TTS_PROVIDER "nope"/);
    expect(() => createVoiceProviders({ ...env, STT_PROVIDER: "nope" })).toThrow(/STT_PROVIDER "nope"/);
  });

  it("caches forReply by voice, instructions and speed", () => {
    const { tts } = createVoiceProviders(env);
    const a = tts.forReply(reply("calm"), voice);
    expect(tts.forReply(reply("calm"), voice)).toBe(a);
    expect(tts.forReply(reply("anxious"), voice)).not.toBe(a);
    expect(tts.forReply(reply("calm", "coral", 1.1), voice)).not.toBe(a);
    expect(tts.forReply(reply("calm", "onyx"), voice)).not.toBe(a);
  });

  it("#75: forSegment caches per voice, instructions and speed, apart from forReply", () => {
    const tts = createVoiceProviders(env).tts;
    const a = tts.forSegment!(reply("calm"), "sad", voice);
    expect(tts.forSegment!(reply("other"), "sad", voice)).toBe(a); // reply instructions are not part of the key
    expect(tts.forSegment!(reply("calm"), "angry", voice)).not.toBe(a);
    expect(tts.forSegment!(reply("calm", "coral", 1.2), "sad", voice)).not.toBe(a);
    expect(tts.forSegment!(reply("calm", "onyx"), "sad", voice)).not.toBe(a);
    expect(a).not.toBe(tts.forReply(reply("sad"), voice));
  });

  it("rejects an invalid voice with a clear error", () => {
    const { tts } = createVoiceProviders(env);
    expect(() => tts.forReply(reply("x", "bogus"), voice)).toThrow(/Invalid OpenAI ttsVoiceId "bogus"/);
    for (const v of ["verse", "marin", "cedar"]) expect(tts.forReply(reply("x", v), voice)).toBeDefined(); // #75
  });

  it("builds an STT without network", () => {
    expect(createVoiceProviders(env).stt()).toBeDefined();
  });

  it("keeps openai.TTS / openai.STT inside src/providers/", () => {
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const offenders = walk(src)
      .filter((f) => !f.includes(`${join(src, "providers")}/`))
      .filter((f) => /agents-plugin-openai|openai\.(TTS|STT)\b/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("openaiSttOptions (#98)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("defaults: English, near-field noise reduction, no prompt (opt-in, #98), the plugin's server VAD", () => {
    expect(openaiSttOptions({})).toEqual({ language: "en", noiseReductionType: "near_field" });
    expect(openaiSttOptions({ STT_PROMPT: "1" }).prompt).toBe(DEFAULT_STT_PROMPT);
  });

  it("STT_NOISE_REDUCTION far_field / off", () => {
    expect(openaiSttOptions({ STT_NOISE_REDUCTION: "far_field" }).noiseReductionType).toBe("far_field");
    expect(openaiSttOptions({ STT_NOISE_REDUCTION: "OFF" })).not.toHaveProperty("noiseReductionType");
  });

  it("invalid STT_NOISE_REDUCTION warns and uses near_field", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(openaiSttOptions({ STT_NOISE_REDUCTION: "loud" }).noiseReductionType).toBe("near_field");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Invalid STT_NOISE_REDUCTION"));
  });

  it("STT_PROMPT custom text or off; no prompt for gpt-realtime-whisper", () => {
    expect(openaiSttOptions({ STT_PROMPT: "A GP consultation." }).prompt).toBe("A GP consultation.");
    expect(openaiSttOptions({ STT_PROMPT: "off" })).not.toHaveProperty("prompt");
    expect(openaiSttOptions({}, "gpt-realtime-whisper")).not.toHaveProperty("prompt");
  });

  it("STT_VAD_SILENCE_MS overrides only the silence of the plugin's server VAD; invalid warns and keeps 350", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(openaiSttOptions({ STT_VAD_SILENCE_MS: "200" }).turnDetection).toEqual({
      type: "server_vad", threshold: 0.5, prefix_padding_ms: 600, silence_duration_ms: 200,
    });
    expect(openaiSttOptions({ STT_VAD_SILENCE_MS: "5" }).turnDetection).toMatchObject({ silence_duration_ms: 350 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Invalid STT_VAD_SILENCE_MS"));
    expect(openaiSttOptions({}).turnDetection).toBeUndefined();
  });

  it("STT_VAD_THRESHOLD overrides only the threshold of the plugin's server VAD; invalid warns and keeps 0.5", () => {
    expect(openaiSttOptions({ STT_VAD_THRESHOLD: "0.7" }).turnDetection).toEqual({
      type: "server_vad",
      threshold: 0.7,
      prefix_padding_ms: 600,
      silence_duration_ms: 350,
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(openaiSttOptions({ STT_VAD_THRESHOLD: "2" }).turnDetection).toMatchObject({ threshold: 0.5 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Invalid STT_VAD_THRESHOLD"));
  });

  it("the STT instance gets the options (server VAD threshold visible on the plugin instance)", () => {
    const stt = createVoiceProviders({ ...env, STT_VAD_THRESHOLD: "0.65" }).stt() as unknown as { turnDetection?: { threshold?: number } };
    expect(stt.turnDetection?.threshold).toBe(0.65);
  });
});
