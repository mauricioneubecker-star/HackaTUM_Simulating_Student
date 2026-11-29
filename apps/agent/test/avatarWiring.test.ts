/** #189 (#93 CP2 follow-up): the cascade's avatar wiring (src/pipelines/cascade/index.ts avatarStartOptions). */
import { describe, expect, it, vi } from "vitest";
import { avatarStartOptions } from "../src/pipelines/cascade/index.js";

describe("avatarStartOptions", () => {
  it("no active avatar (AVATAR=none, or an Anam start that failed / landed late): no cues, no JSON lines", () => {
    const agent = { enableAvatarCues: vi.fn() };
    expect(avatarStartOptions(agent, { active: false })).toEqual({});
    expect(agent.enableAvatarCues).not.toHaveBeenCalled();
  });

  it("active avatar: cues on and lk.transcription as JSON lines (Anam's format)", () => {
    const agent = { enableAvatarCues: vi.fn() };
    expect(avatarStartOptions(agent, { active: true })).toEqual({ outputOptions: { jsonFormat: true } });
    expect(agent.enableAvatarCues).toHaveBeenCalledOnce();
  });
});
