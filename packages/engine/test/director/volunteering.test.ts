/** D-RM5 / #180: real release rules, fixed seeds, no model calls. */
import { describe, expect, it } from "vitest";
import type { BrainDecision, FactId, MvpCaseFile, MvpFact, StudentAct } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { BrainGuard } from "../../src/director/brainGuard.js";
import { BACKGROUND_VOLUNTEER_PROBABILITY, canVolunteer, volunteerDraw } from "../../src/director/volunteering.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { a, st } from "./policyFixtures.js";

const CASE = loadRepoCase("angina-stable-001");
const T2DM = loadRepoCase("t2dm-newonset-001");
const proposal = (factId: FactId): BrainDecision["releases"][number] => ({ factId, toStage: "full", addressedBy: "volunteered", evidence: "" });

function run(seed: number, ids: FactId[] = ["F-headache"], acts: StudentAct[] = [], c: MvpCaseFile = CASE, maxSentences = 3) {
  const guard = new BrainGuard(c, "P-downplayer", { maxSentences }, { seed, ruleFloor: false });
  return guard.guard({
    state: st(c, "P-downplayer", 4), rapport: 0.1, flags: [], utterance: "Okay, doctor.", ruleAnalysis: a(),
    decision: { analysis: { topics: [], acts }, releases: ids.map(proposal), iceReleases: [], deflections: [], reason: "test" },
  });
}

describe("30% unrelated background volunteering (#180)", () => {
  it("uses one stable turn draw, with explicit seeds independent of random session ids", () => {
    expect(BACKGROUND_VOLUNTEER_PROBABILITY).toBe(0.3);
    expect(volunteerDraw({ sessionId: "a", turn: 4 }, 3)).toBe(volunteerDraw({ sessionId: "b", turn: 4 }, 3));
    expect(volunteerDraw({ sessionId: "a", turn: 4 }, 3)).toBeLessThan(0.3);
    expect(volunteerDraw({ sessionId: "a", turn: 4 }, 1)).toBeGreaterThanOrEqual(0.3);
    expect(volunteerDraw({ sessionId: "a", turn: 4 })).not.toBe(volunteerDraw({ sessionId: "b", turn: 4 }));
    const count = Array.from({ length: 1000 }, (_, seed) => volunteerDraw({ sessionId: "a", turn: 4 }, seed)).filter((n) => n < 0.3).length;
    expect(count).toBeGreaterThan(250);
    expect(count).toBeLessThan(350);
  });

  it("permits an opted-in existing fact only on the successful turn opportunity", () => {
    const allowed = run(3);
    expect(allowed.releases.map((r) => r.id)).toEqual(["F-headache"]);
    expect(allowed.releases[0]!.say).toBe(CASE.medical.facts.find((f) => f.id === "F-headache")!.lay);
    expect(allowed.events).toContain("volunteer_allowed:F-headache");
    expect(run(3)).toEqual(allowed); // retries do not draw again
    expect(run(1).releases).toEqual([]);
    expect(run(1).events).toContain("volunteer_skipped:F-headache:chance");
    expect(run(1).capped).toBeUndefined(); // a failed chance is never a deferred answer
  });

  it("requires explicit unrelatedness; clinical background, negatives and risk factors never inherit it", () => {
    expect(run(3, ["F-neg-infection", "F-allergy", "F-work", "F-med-bp", "F-pain"]).releases).toEqual([]);
    const base = CASE.medical.facts.find((f) => f.id === "F-headache")!;
    for (const change of [{ volunteer: undefined }, { relevance: "key" }, { relevance: "risk_factor" }, { reveal: "rapport" }, { triggers: ["rapport>=0.6"] }, { untruth: { kind: "lie", stated: "No.", caughtWhen: [], onCaught: "correct" } }]) {
      expect(canVolunteer({ ...base, ...change } as MvpFact)).toBe(false);
    }
  });

  it("allows at most one volunteer, independent of candidate count, and never carries the extra", () => {
    const c = structuredClone(CASE);
    c.medical.facts.push({ ...c.medical.facts.find((f) => f.id === "F-headache")!, id: "F-other" });
    const r = run(3, ["F-headache", "F-other"], [], c);
    expect(r.releases.map((f) => f.id)).toEqual(["F-headache"]);
    expect(r.events).toContain("release_blocked:F-other:cap");
    expect(r.capped).toBeUndefined();
    expect(run(1, ["F-headache", "F-other"], [], c).releases).toEqual([]);
  });

  it.each(["meta_probe", "closing", "unclear"] as const)("does not volunteer on %s", (act) => {
    expect(run(3, ["F-headache"], [act]).releases).toEqual([]);
  });

  it("answers mixed positive/negative medication facts regardless of a failed opportunity", () => {
    const personaId = T2DM.personas[0]!.id;
    const guard = new BrainGuard(T2DM, personaId, { maxSentences: 2 }, { seed: 1, ruleFloor: false });
    const r = guard.guard({
      state: st(T2DM, personaId, 4), rapport: 0.5, flags: [], utterance: "Any medication?", ruleAnalysis: a(),
      decision: { analysis: { topics: [{ topic: "medication", evidence: "medication" }], acts: ["closed_question"] }, releases: [proposal("F-meds")], iceReleases: [], deflections: [], reason: "test" },
    });
    expect(r.releases[0]).toMatchObject({ id: "F-meds", say: T2DM.medical.facts.find((f) => f.id === "F-meds")!.lay });
    expect(r.events).not.toContain("volunteer_allowed:F-meds");
  });

  it("fills the cap with the asked answer before a volunteer, even if the brain puts the volunteer first", () => {
    const guard = new BrainGuard(CASE, "P-downplayer", { maxSentences: 1 }, { seed: 3, ruleFloor: false });
    const r = guard.guard({
      state: st(CASE, "P-downplayer", 4), rapport: 0.5, flags: [], utterance: "Any cough?", ruleAnalysis: a(),
      decision: { analysis: { topics: [{ topic: "cough", evidence: "cough" }], acts: [] }, releases: [proposal("F-headache"), proposal("F-neg-infection")], iceReleases: [], deflections: [], reason: "test" },
    });
    expect(r.releases.map((f) => f.id)).toEqual(["F-neg-infection"]);
    expect(r.capped).toBeUndefined();
    expect(r.events).toContain("release_blocked:F-headache:cap");
  });

  it("wires EngineConfig.seed into the actual engine guard", async () => {
    const decide: BrainDecision = { analysis: { topics: [], acts: ["closed_question"] }, releases: [proposal("F-headache")], iceReleases: [], deflections: [], reason: "test" };
    // At turn 4 seed 3 allows and seed 1 withholds. Earlier turns make no proposals.
    for (const seed of [3, 1]) {
      let turn = 0;
      const e = createEngineFactory({ brain: () => ({ decide: async () => (++turn === 4 ? decide : { ...decide, releases: [] }) }) }).create({
        caseFile: CASE, personaId: "P-downplayer", sessionId: `random-${seed}`,
        llm: { stream: async function* () {} }, config: { director: "llm", speaker: "template", speakerModel: "none", seed },
      });
      const opening = await e.open();
      e.commit(opening.replyId, { heardText: await collectText(opening), interrupted: false });
      for (let n = 1; n <= 4; n++) {
        const r = await e.respond("Okay, doctor.");
        const text = await collectText(r);
        if (n === 4) expect(r.plan.releases.some((f) => f.id === "F-headache")).toBe(seed === 3);
        e.commit(r.replyId, { heardText: text, interrupted: false });
      }
    }
  });
});
