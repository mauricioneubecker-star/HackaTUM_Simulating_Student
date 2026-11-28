/** D-CM38: social-history mention logs must not become a direction-note veto. */
import { describe, expect, it } from "vitest";
import type { BrainDecision, FactStage } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { BrainGuard } from "../../src/director/brainGuard.js";
import { buildActorMonitorView, checkActorText } from "../../src/speaker/actorMonitor.js";
import { a, st } from "../director/policyFixtures.js";

const CASE = loadRepoCase("angina-stable-001");
const PERSONA = "P-downplayer";

function inspect(note: string, smokingStage: FactStage = "hidden") {
  const state = st(CASE, PERSONA, 3, {
    "F-pain": { stage: "full", spokenAtTurn: 1 },
    "F-smoking": { stage: smokingStage },
  });
  const decision: BrainDecision = {
    analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "",
    direction: { intent: "neutral", note, refs: [] },
  };
  const stages = Object.fromEntries(Object.entries(state.facts).map(([id, value]) => [id, value.stage]));
  const mentions = checkActorText(note, buildActorMonitorView(CASE, PERSONA), { released: stages });
  const guarded = new BrainGuard(CASE, PERSONA, { maxSentences: 3 }).guard({
    flags: [], state, decision, ruleAnalysis: a(), utterance: "Okay.", rapport: 0.5,
  });
  return { mentions, guarded };
}

describe("social-history mentions remain log-only when consumed by the brain guard", () => {
  it.each([
    ["Pause briefly when sleep is discussed.", "hidden", "sleep"],
    ["Pause if smoking comes up.", "full", "smoking"],
  ] as const)("keeps permitted delivery: %s", (note, stage, topic) => {
    const { mentions, guarded } = inspect(note, stage);
    expect(mentions).toEqual([`social_history_topic:${topic}`]);
    expect(guarded.direction?.note).toBe(note);
    expect(guarded.events).not.toContain("direction_dropped_leak");
  });

  it("still rejects an actual hidden smoking-fact leak", () => {
    const { mentions, guarded } = inspect("Explain the smoking calmly.");
    expect(mentions).toContain("leak_suspect:F-smoking");
    expect(mentions).toContain("social_history_topic:smoking");
    expect(guarded.direction).toBeUndefined();
    expect(guarded.events).toContain("direction_dropped_leak");
  });
});
