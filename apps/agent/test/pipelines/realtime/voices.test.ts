import { describe, expect, it } from "vitest";
import { realtimeModelId, openaiRealtimeModel } from "../../../src/providers/openaiRealtime.js";
import { DEFAULT_REALTIME_VOICE, REALTIME_VOICES, realtimeVoiceFor } from "../../../src/pipelines/realtime/voices.js";

describe("realtimeVoiceFor", () => {
  it("keeps names the realtime list has", () => {
    for (const v of ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer"]) expect(realtimeVoiceFor(v)).toBe(v);
  });

  it("maps the TTS-only voices to a neighbour and falls back for unknown ones", () => {
    expect(realtimeVoiceFor("fable")).toBe("verse");
    expect(realtimeVoiceFor("nova")).toBe("coral");
    expect(realtimeVoiceFor("onyx")).toBe("cedar");
    expect(realtimeVoiceFor("Sage ")).toBe("sage");
    expect(realtimeVoiceFor("bogus")).toBe(DEFAULT_REALTIME_VOICE);
    expect(REALTIME_VOICES).toContain(realtimeVoiceFor("nova"));
  });

  it("maps every OpenAI TTS voice the persona schema accepts to a realtime voice", () => {
    for (const v of ["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"])
      expect(REALTIME_VOICES).toContain(realtimeVoiceFor(v));
  });
});

describe("realtime model construction (no network)", () => {
  it("REALTIME_MODEL defaults to gpt-realtime and can be overridden", () => {
    expect(realtimeModelId({})).toBe("gpt-realtime");
    expect(realtimeModelId({ REALTIME_MODEL: "gpt-realtime-mini" })).toBe("gpt-realtime-mini");
  });

  it("gated mode: server turn detection off, input transcription on", () => {
    const m = openaiRealtimeModel({ OPENAI_API_KEY: "sk-test-not-used" }, { voice: "sage" });
    expect(m.model).toBe("gpt-realtime");
    expect(m.capabilities.turnDetection).toBe(false);
    expect(m.capabilities.userTranscription).toBe(true);
  });
});
