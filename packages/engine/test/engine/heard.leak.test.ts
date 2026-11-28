/**
 * Marker-free leak check (#151): a hidden fact whose lay wording overlaps a wording released in the same turn must not
 * raise `leak_suspect`; a real leak still does.
 */
import { describe, expect, it } from "vitest";
import type { MvpFact } from "@vip/shared";
import { resolveUnmarked } from "../../src/engine/heard.js";

const duration = {
  id: "F-duration",
  category: "symptom.timing",
  relevance: "key",
  truth: "each episode lasts 5-10 minutes",
  lay: "Five, ten minutes, then it eases.",
  reveal: "specific_question",
} as unknown as MvpFact;

const plan = {
  releases: [{ id: "F-relief", stage: "full", say: "It goes off after a few minutes, then it eases." }],
  iceReleases: [],
} as never;

describe("resolveUnmarked leak check (#151)", () => {
  it("does not flag F-duration when the turn correctly releases F-relief with overlapping lay words", () => {
    const r = resolveUnmarked(
      plan,
      { heardText: "It goes off after a few minutes, then it eases.", interrupted: false },
      new Map(),
      [],
      [duration],
    );
    expect(r.events).not.toContain("leak_suspect:F-duration");
  });

  it("still flags F-duration when its distinctive wording is spoken", () => {
    const r = resolveUnmarked(
      plan,
      { heardText: "Five, ten minutes each time, then it eases. It goes off after a few minutes.", interrupted: false },
      new Map(),
      [],
      [duration],
    );
    expect(r.events).toContain("leak_suspect:F-duration");
  });
});
