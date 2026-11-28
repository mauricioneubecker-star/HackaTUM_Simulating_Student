/** buildBodyPoints (src/encounter/bodyPoints.ts, CONTRACTS §5 0.1.20): order of regions and felt texts. */
import { describe, expect, it } from "vitest";
import type { FactStage, MvpFact, SessionSnapshot } from "@vip/shared";
import { buildBodyPoints } from "../../src/encounter/bodyPoints.js";

/**
 * A minimal fact with a body point.
 * @param id Fact id.
 * @param region Body region.
 * @param felt Felt wording.
 * @returns The fact.
 */
function fact(id: `F-${string}`, region: NonNullable<MvpFact["body"]>["region"], felt: string): MvpFact {
  return { id, category: "symptom", relevance: "key", truth: `truth of ${id}`, lay: felt, body: { region, felt } };
}

/**
 * Snapshot fact stages from a plain map.
 * @param stages Stage per fact id.
 * @returns `SessionSnapshot["facts"]`.
 */
function stagesOf(stages: Record<string, FactStage>): SessionSnapshot["facts"] {
  return Object.fromEntries(Object.entries(stages).map(([id, stage]) => [id, { stage }])) as SessionSnapshot["facts"];
}

const FACTS = [fact("F-a", "chest", "Tight chest"), fact("F-b", "head", "Pounding head"), fact("F-c", "chest", "Worse on stairs")];

describe("buildBodyPoints", () => {
  it("regions come in the case-file order of their first shown fact, whatever was shown first", () => {
    // F-b (head) was heard before F-a (chest): the list still starts with chest, the earlier fact in the file.
    expect(buildBodyPoints(FACTS, stagesOf({ "F-b": "full", "F-a": "full" })).map((p) => p.region)).toEqual(["chest", "head"]);
  });

  it("a region whose earlier fact is not shown is placed by its first shown fact", () => {
    const points = buildBodyPoints(FACTS, stagesOf({ "F-a": "vague", "F-b": "full", "F-c": "corrected" }));
    expect(points).toEqual([
      { region: "head", felt: ["Pounding head"] },
      { region: "chest", felt: ["Worse on stairs"] },
    ]);
  });
});
