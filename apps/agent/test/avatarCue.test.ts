/** #93 CP2: cue tag helpers (src/avatar/cue.ts). */
import { ReadableStream } from "node:stream/web";
import { describe, expect, it } from "vitest";
import { EMOTION_LABELS } from "@vip/shared";
import { CUE_MIN_INTENSITY, cueTagFor, stripCueTags, withCueTag } from "../src/avatar/cue.js";

describe("cueTagFor", () => {
  it("tags every non-neutral label at or above the minimum intensity, 1:1 as the Anam cue name", () => {
    for (const label of EMOTION_LABELS.filter((l) => l !== "neutral")) {
      expect(cueTagFor({ label, intensity: CUE_MIN_INTENSITY })).toBe(`[${label}] `);
    }
  });
  it("sends nothing for neutral, faint moods, a missing emotion or NaN", () => {
    expect(cueTagFor({ label: "neutral", intensity: 1 })).toBe("");
    expect(cueTagFor({ label: "concerned", intensity: 0.17 })).toBe("");
    expect(cueTagFor(undefined)).toBe("");
    expect(cueTagFor({ label: "sad", intensity: Number.NaN })).toBe("");
  });
});

describe("stripCueTags / withCueTag", () => {
  it("strips our tags anywhere but leaves other brackets", () => {
    expect(stripCueTags("[warm] Thank you, doctor.")).toBe("Thank you, doctor.");
    expect(stripCueTags("Well [laughter] maybe.")).toBe("Well maybe.");
    expect(stripCueTags("[sighs] I see.")).toBe("[sighs] I see.");
  });
  it("puts the tag first and passes every chunk through; an empty tag returns the same stream", async () => {
    const src = () => ReadableStream.from(["Now ", "and then."]);
    let out = "";
    for await (const c of withCueTag(src(), "[sad] ")) out += c as string;
    expect(out).toBe("[sad] Now and then.");
    const same = src();
    expect(withCueTag(same, "")).toBe(same);
  });
});
