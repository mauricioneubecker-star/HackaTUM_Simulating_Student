/** #93 CP2: cue tag helpers (src/avatar/cue.ts). */
import { ReadableStream } from "node:stream/web";
import { describe, expect, it } from "vitest";
import { voice } from "@livekit/agents";
import { EMOTION_LABELS } from "@vip/shared";
import { MIN_CUE_INTENSITY } from "@vip/engine";
import { CUE_MIN_INTENSITY, cueTagFor, stripCueTags, withCueTag } from "../src/avatar/cue.js";

describe("cueTagFor", () => {
  it("tags every non-neutral label at or above the minimum intensity, 1:1 as the Anam cue name", () => {
    for (const label of EMOTION_LABELS.filter((l) => l !== "neutral")) {
      expect(cueTagFor({ label, intensity: CUE_MIN_INTENSITY })).toBe(`[${label}] `);
    }
  });
  it("a stoic persona's faint positive cue at the #157 floor (0.2) still goes out; just below it does not", () => {
    expect(CUE_MIN_INTENSITY).toBe(MIN_CUE_INTENSITY); // #189: the engine's floor (#157), not a copy
    expect(CUE_MIN_INTENSITY).toBe(0.2);
    expect(cueTagFor({ label: "happy", intensity: 0.2 })).toBe("[happy] ");
    expect(cueTagFor({ label: "warm", intensity: 0.24 })).toBe("[warm] ");
    expect(cueTagFor({ label: "happy", intensity: 0.19 })).toBe("");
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
  it("puts the tag into the first chunk and passes every chunk through; an empty tag returns the same stream", async () => {
    const src = () => ReadableStream.from(["Now ", "and then."]);
    const chunks: unknown[] = [];
    let sent = 0;
    for await (const c of withCueTag(src(), "[sad] ", () => sent++)) chunks.push(c);
    expect(chunks).toEqual(["[sad] Now ", "and then."]);
    expect(sent).toBe(1);
    const same = src();
    expect(withCueTag(same, "")).toBe(same);
  });
  it("keeps the timing of a TimedString first chunk (Anam reads timed, aligned transcripts)", async () => {
    const first = voice.createTimedString({ text: "Thank ", startTime: 0.1, endTime: 0.4 });
    const out: voice.TimedString[] = [];
    for await (const c of withCueTag(ReadableStream.from([first, voice.createTimedString({ text: "you.", startTime: 0.4 })]), "[warm] ")) {
      out.push(c as voice.TimedString);
    }
    expect(voice.isTimedString(out[0])).toBe(true);
    expect(out[0]).toMatchObject({ text: "[warm] Thank ", startTime: 0.1, endTime: 0.4 });
    expect(out[1]?.text).toBe("you.");
  });
  it("an empty transcript stays empty (no lone tag that a barge-in could turn into heard text)", async () => {
    const out: unknown[] = [];
    let sent = 0;
    for await (const c of withCueTag(ReadableStream.from([] as string[]), "[sad] ", () => sent++)) out.push(c);
    expect(out).toEqual([]);
    expect(sent).toBe(0);
  });
});
