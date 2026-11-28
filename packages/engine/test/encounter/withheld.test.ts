/**
 * Asked-but-withheld entries (#103): no trigger, rapport gate, already told, guard-blocked, released items excluded,
 * cap. Pure: hand-made plan and snapshot on angina-stable-001.
 */
import type { QuestionTopic, SessionSnapshot, TurnPlan } from "@vip/shared";
import { WITHHELD_MAX } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { describe, expect, it } from "vitest";
import { QUESTION_TOPICS } from "../../src/director/caseView.js";
import { ReleaseRules } from "../../src/director/releaseAllowed.js";
import { buildWithheld } from "../../src/encounter/withheld.js";

const CASE = loadRepoCase("angina-stable-001");
const rules = new ReleaseRules(CASE, "P-downplayer");

/**
 * @param topics Topics asked this turn.
 * @param over Plan overrides.
 * @returns A minimal plan.
 */
function plan(topics: QuestionTopic[], over: Partial<TurnPlan> = {}): TurnPlan {
  return {
    turn: 2,
    analysis: { topics, acts: [], source: "rules" } as unknown as TurnPlan["analysis"],
    releases: [],
    iceReleases: [],
    deflections: [],
    rapport: 0.3,
    affect: {} as TurnPlan["affect"],
    ...over,
  };
}

/**
 * @param facts Stage per fact id (default hidden).
 * @param ice Released ICE ids.
 * @returns A minimal snapshot.
 */
function snap(facts: Record<string, string> = {}, ice: string[] = []): SessionSnapshot {
  return {
    facts: Object.fromEntries(Object.entries(facts).map(([k, stage]) => [k, { stage }])),
    ice: Object.fromEntries(ice.map((i) => [i, { released: true }])),
  } as unknown as SessionSnapshot;
}

describe("buildWithheld", () => {
  it("lists an asked fact with no firing trigger as no_trigger", () => {
    expect(buildWithheld(rules, plan(["pain_radiation"]), snap(), [])).toEqual([
      { id: "F-radiation", topic: "pain_radiation", why: "no_trigger" },
    ]);
  });
  it("lists a rapport-gated ICE item below its gate as rapport_gate", () => {
    const out = buildWithheld(rules, plan(["concerns"]), snap(), []);
    expect(out).toContainEqual({ id: "I-concern", topic: "concerns", why: "rapport_gate" });
  });
  it("lists an item that was already told as already_told", () => {
    const out = buildWithheld(rules, plan(["pain_site"]), snap({ "F-pain": "full" }), []);
    expect(out).toEqual([{ id: "F-pain", topic: "pain_site", why: "already_told" }]);
    expect(buildWithheld(rules, plan(["concerns"]), snap({}, ["I-concern"]), [])).toContainEqual({
      id: "I-concern",
      topic: "concerns",
      why: "already_told",
    });
  });
  it("names the guard rule of a release_blocked event", () => {
    const out = buildWithheld(rules, plan(["pain_radiation"]), snap(), ["release_blocked:F-radiation:illegal_step"]);
    expect(out).toEqual([{ id: "F-radiation", topic: "pain_radiation", why: "blocked:illegal_step" }]);
  });
  it("leaves out released items and unasked topics", () => {
    const released = { id: "F-radiation", toStage: "full", because: "x" } as unknown as TurnPlan["releases"][number];
    expect(buildWithheld(rules, plan(["pain_radiation"], { releases: [released] }), snap(), [])).toEqual([]);
    expect(buildWithheld(rules, plan([]), snap(), [])).toEqual([]);
  });
  it("caps the list", () => {
    const out = buildWithheld(rules, plan([...QUESTION_TOPICS]), snap(), []);
    expect(out.length).toBe(WITHHELD_MAX);
  });
});
