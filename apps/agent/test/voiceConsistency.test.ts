/**
 * Regression: "the voice changes inside one conversation" (CM report, 2026-11-29). Every TTS path of a session (session
 * TTS, per-reply stream, per-sentence request, thinking sounds) must use the persona's voice id, and the thinking
 * sounds must carry the same voice anchor as the replies. Fakes only, no network.
 */
import type { VoiceProfile } from "@vip/shared";
import { VOICE_ANCHOR, voiceStyler } from "@vip/engine";
import { describe, expect, it, vi } from "vitest";

const created: { voice: string; instructions: string }[] = [];
vi.mock("@livekit/agents-plugin-openai", async (orig) => {
  const mod = await orig<typeof import("@livekit/agents-plugin-openai")>();
  class FakeTTS extends mod.TTS {
    constructor(opts: { voice: string; instructions: string }) {
      super({ ...opts, apiKey: "test" } as never);
      created.push({ voice: opts.voice, instructions: opts.instructions });
    }
  }
  return { ...mod, TTS: FakeTTS };
});

const { createVoiceProviders } = await import("../src/providers/index.js");
const { fillerInstructions } = await import("../src/pipelines/cascade/fillers.js");

const profile: VoiceProfile = { ttsVoice: "cedar", baseInstructions: "Speak as Frank, a 58-year-old man.", allowedTags: [], speed: 1 };

describe("one persona voice for every TTS path (CM voice-change report)", () => {
  it("reply, sentence and filler synthesis all use the persona voice id", () => {
    created.length = 0;
    const tts = createVoiceProviders({ OPENAI_API_KEY: "test" }).tts;
    const reply = { tts: { voice: profile.ttsVoice, instructions: voiceStyler.instructions(profile, neutralAffect()), speed: 1 } };
    tts.forReply(reply, profile);
    tts.forSegment!(reply, "Sad, quiet.", profile);
    tts.forSegment!(reply, "Angry, sharp.", profile);
    tts.forReply({ tts: { voice: profile.ttsVoice, instructions: fillerInstructions(profile.baseInstructions), speed: 1 } }, profile);
    expect(created.length).toBe(4);
    expect(new Set(created.map((c) => c.voice))).toEqual(new Set(["cedar"]));
  });

  it("the thinking sounds keep the voice anchor and the persona description", () => {
    const i = fillerInstructions(profile.baseInstructions);
    expect(i).toContain(VOICE_ANCHOR);
    expect(i.startsWith(profile.baseInstructions)).toBe(true);
  });
});

/**
 * A calm affect state for the styler.
 * @returns Affect state with every dimension at rest.
 */
function neutralAffect(): Parameters<typeof voiceStyler.instructions>[1] {
  return { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 } as never;
}
