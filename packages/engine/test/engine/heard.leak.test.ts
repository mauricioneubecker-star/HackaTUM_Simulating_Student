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

  const fact = (id: string, lay: string, keywords?: string[]): MvpFact =>
    ({ id, category: "symptom", relevance: "key", truth: "x", lay, reveal: "specific_question", keywords }) as unknown as MvpFact;
  const run = (say: string, heardText: string, hidden: MvpFact[]): string[] =>
    resolveUnmarked(
      { releases: [{ id: "F-relief", stage: "full", say }], iceReleases: [] } as never,
      { heardText, interrupted: false },
      new Map(),
      [],
      hidden,
    ).events;

  it("one distinctive word left after filtering is never enough on its own", () => {
    // hidden content: five, minutes, then, eases; released covers minutes / then / eases, leaving only "five".
    expect(run("It goes off after a few minutes, then it eases.", "It goes off after a few minutes, then it eases.", [duration])).toEqual([]);
    // the single distinctive word is heard together with the unfiltered overlap: flagged
    expect(run("It goes off after a few minutes, then it eases.", "Five minutes, then it eases.", [duration])).toContain("leak_suspect:F-duration");
  });

  it("no distinctive word left: the unfiltered check decides (not 'never flagged')", () => {
    const h = fact("F-x", "Stand still a few minutes.");
    expect(run("Stand still a few minutes.", "Stand still for a few minutes, honestly.", [h])).toContain("leak_suspect:F-x");
  });

  it("a realistic partial leak with two distinctive words is still flagged", () => {
    const h = fact("F-rad", "The pain spreads into my left arm and jaw.");
    expect(run("It goes off after a few minutes.", "The pain spreads into my left arm, and it goes off after a few minutes.", [h])).toContain("leak_suspect:F-rad");
  });

  it("accepted miss: a hidden fact's wording mostly shared with the release is not flagged without its one distinctive word", () => {
    const h = fact("F-a", "Burning pressure behind the breastbone.");
    const say = "Pressure behind the breastbone when I walk.";
    expect(run(say, say, [h])).toEqual([]); // documented miss: "burning" absent, the rest was legitimately released
    expect(run(say, `${say} It is burning.`, [h])).toContain("leak_suspect:F-a"); // the distinctive word is heard
  });

  it("keyword path: keywords made only of released words do not flag a hidden fact (F-relief vs F-duration)", () => {
    const h = fact("F-duration", "Five, ten minutes, then it eases.", ["minutes", "eases"]);
    expect(run("It goes off after a few minutes, then it eases.", "It goes off after a few minutes, then it eases.", [h])).toEqual([]);
  });

  it("template-spoken ICE lines are still recognised as heard (#158, threshold 0.6)", () => {
    const text = "thinks it's a pulled muscle from heavy lifting at the allotment";
    const spoken = "I think it's a pulled muscle from heavy lifting at the allotment.";
    const r = resolveUnmarked(
      { releases: [], iceReleases: [{ id: "I-idea", text }] } as never,
      { heardText: spoken, interrupted: true },
      new Map(),
      [],
      [],
    );
    expect([...r.ice]).toEqual(["I-idea"]);
  });
});
