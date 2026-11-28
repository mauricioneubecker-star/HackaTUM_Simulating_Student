import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { VoiceProfile } from "@vip/shared";
import { describe, expect, it } from "vitest";
import { createVoiceProviders } from "../src/providers/index.js";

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

  it("keeps openai.TTS / openai.STT and the ElevenLabs plugin inside src/providers/ (D-CM13)", () => {
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const offenders = walk(src)
      .filter((f) => !f.includes(`${join(src, "providers")}/`))
      .filter((f) => /agents-plugin-(openai|elevenlabs)|openai\.(TTS|STT)\b/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
