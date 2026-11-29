/**
 * #181 (from #139, run record docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96): a fact the
 * per-turn release cap drops is no longer spoken as a refusal. The topic gets its own `cap` deflection (never
 * `rapport_too_low`), the fact goes on `TurnPlan.capped` and is released first on the next turn (carry-over), and
 * topics not in the case keep `not_in_case`. Rules path and brain guard, real case files, no network.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { BrainDecision, MvpCaseFile, PersonaId, QuestionTopic, StudentAct } from "@vip/shared";
import { BrainGuard } from "../../src/director/brainGuard.js";
import { CARRY_CUE, RuleDisclosurePolicy } from "../../src/director/policy.js";
import { rulePlanCapEvents } from "../../src/engine/director.js";
import { a, loadCase, st } from "./policyFixtures.js";

let ANGINA: MvpCaseFile;
let T2DM: MvpCaseFile;
let PNEU: MvpCaseFile;
beforeAll(async () => {
  [ANGINA, T2DM, PNEU] = await Promise.all([
    loadCase("angina-stable-001"),
    loadCase("t2dm-newonset-001"),
    loadCase("pneumonia-cap-001"),
  ]);
});

/**
 * Rule policy for a persona.
 * @param c Case.
 * @param p Persona id.
 * @param maxSentences Persona maxSentences (terse 2, average 3).
 * @returns RuleDisclosurePolicy.
 */
function policy(c: MvpCaseFile, p: string, maxSentences: number): RuleDisclosurePolicy {
  return new RuleDisclosurePolicy(c, p as PersonaId, { maxSentences });
}

/**
 * Brain guard for a persona.
 * @param c Case.
 * @param p Persona id.
 * @param maxSentences Persona maxSentences.
 * @returns BrainGuard (rule floor on, as in the engine).
 */
function guard(c: MvpCaseFile, p: string, maxSentences: number): BrainGuard {
  return new BrainGuard(c, p as PersonaId, { maxSentences });
}

/**
 * A brain decision whose topics are backed by evidence spans and which proposes `full`/`untruth` releases.
 * @param topics `[topic, evidence]` pairs.
 * @param releases `[factId, toStage, evidence]` triples.
 * @param acts Acts.
 * @returns BrainDecision.
 */
function dec(
  topics: Array<[QuestionTopic, string]>,
  releases: Array<[string, "full" | "untruth" | "vague", string]>,
  acts: StudentAct[] = ["multi_question"],
): BrainDecision {
  return {
    analysis: { topics: topics.map(([topic, evidence]) => ({ topic, evidence })), acts },
    releases: releases.map(([factId, toStage, evidence]) => ({ factId, toStage, addressedBy: "direct", evidence })),
    iceReleases: [],
    deflections: [],
    reason: "",
  } as unknown as BrainDecision;
}

/**
 * Ids of releases.
 * @param xs Releases.
 * @returns Their ids.
 */
const ids = (xs: { id: string }[]): string[] => xs.map((x) => x.id);

describe("#181 rules path: the cap gets its own reason", () => {
  it("s6 T17 (Sabine): smoking, alcohol, diet, exercise → the 4th fact capped and deflected as `cap`, never rapport_too_low", () => {
    const plan = policy(T2DM, "P-distrustful", 3).plan(
      st(T2DM, "P-distrustful", 17, { "F-thirst": { stage: "full" } }),
      a(["smoking", "alcohol", "diet", "exercise"], ["multi_question"]),
      0.45,
    );
    // Rules order by relevance (risk factors before background), so here the capped one is F-alcohol.
    expect(ids(plan.releases)).toEqual(["F-diet", "F-exercise", "F-smoking"]);
    // F-knee (red herring, also on exercise) is capped too, but exercise is answered (F-exercise): no deflection there.
    expect(plan.capped).toEqual(["F-knee", "F-alcohol"]);
    expect(plan.deflections).toEqual([{ topic: "alcohol", reason: "cap" }]);
    expect(rulePlanCapEvents(plan)).toEqual(["release_blocked:F-knee:cap", "release_blocked:F-alcohol:cap"]);
  });

  it("s1 T4 (Frank, terse): relief, duration, triggers → F-rest capped, triggers deflected as `cap`", () => {
    const plan = policy(ANGINA, "P-downplayer", 2).plan(
      st(ANGINA, "P-downplayer", 4, { "F-pain": { stage: "full" }, "F-onset": { stage: "full" } }),
      a(["relief", "duration", "triggers"], ["multi_question"]),
      0.45,
    );
    expect(plan.releases).toHaveLength(2);
    expect(plan.capped).toContain("F-rest");
    expect(plan.deflections).toContainEqual({ topic: "triggers", reason: "cap" });
    expect(plan.deflections.some((d) => d.reason === "rapport_too_low")).toBe(false);
  });

  it("a topic not in the case keeps not_in_case on a capped turn (never cap or rapport_too_low)", () => {
    const plan = policy(T2DM, "P-distrustful", 3).plan(
      st(T2DM, "P-distrustful", 17),
      a(["smoking", "alcohol", "diet", "exercise", "travel"], ["multi_question"]),
      0.45,
    );
    expect(plan.deflections).toContainEqual({ topic: "travel", reason: "not_in_case" });
    expect(plan.deflections.filter((d) => d.topic === "travel")).toHaveLength(1);
  });

  it("no capped list and no cap events on a turn within the cap", () => {
    const plan = policy(T2DM, "P-distrustful", 3).plan(st(T2DM, "P-distrustful", 5), a(["smoking"]), 0.45);
    expect(plan.capped).toBeUndefined();
    expect(rulePlanCapEvents(plan)).toEqual([]);
  });
});

describe("#181 rules path: carry-over", () => {
  it("s6 T18: the fact capped on T17 is released first, with the carry cue, next to the new question's fact", () => {
    const state = st(T2DM, "P-distrustful", 18, {
      "F-smoking": { stage: "full" },
      "F-alcohol": { stage: "full" },
      "F-diet": { stage: "untruth", spokenAtTurn: 17 },
      "F-exercise": { cappedAtTurn: 17 },
    });
    const plan = policy(T2DM, "P-distrustful", 3).plan(state, a(["medication"], ["closed_question"]), 0.45);
    expect(ids(plan.releases)).toEqual(["F-exercise", "F-meds"]);
    expect(plan.releases[0]?.cue).toBe(CARRY_CUE);
    expect(plan.releases[0]?.because).toMatch(/^carry_over:t17\|/);
    expect(plan.deflections).toEqual([]);
    expect(rulePlanCapEvents(plan)).toEqual(["carry_over:F-exercise"]);
  });

  it("s5 T2 (Mr Klein, terse, cap 2): two carried facts take at most one slot, the other is carried again", () => {
    const state = st(PNEU, "P-withdrawn", 2, {
      "F-cough": { stage: "full" },
      "F-fever": { stage: "full" },
      "F-onset": { cappedAtTurn: 1 },
      "F-breath": { cappedAtTurn: 1 },
    });
    const plan = policy(PNEU, "P-withdrawn", 2).plan(state, a(["allergies"], ["closed_question"]), 0.29);
    expect(ids(plan.releases)).toEqual(["F-onset", "F-allergy"]);
    expect(plan.capped).toEqual(["F-breath"]);
    expect(plan.deflections).toEqual([]); // breathing was not asked this turn
  });

  it("a carried fact fills a free slot after the new question's facts when it did not fit first", () => {
    const state = st(PNEU, "P-withdrawn", 2, { "F-onset": { cappedAtTurn: 1 }, "F-breath": { cappedAtTurn: 1 } });
    const plan = policy(PNEU, "P-withdrawn", 2).plan(state, a([], ["empathy_statement"]), 0.29);
    expect(ids(plan.releases)).toEqual(["F-onset", "F-breath"]);
  });

  it("asked again later: the carry lasts one turn, then the fact needs to be asked (normal rules)", () => {
    const stale = st(T2DM, "P-distrustful", 19, { "F-exercise": { cappedAtTurn: 17 } });
    expect(ids(policy(T2DM, "P-distrustful", 3).plan(stale, a(["medication"]), 0.45).releases)).toEqual(["F-meds"]);
    const askedAgain = policy(T2DM, "P-distrustful", 3).plan(stale, a(["exercise"]), 0.45);
    expect(ids(askedAgain.releases)).toContain("F-exercise");
    expect(askedAgain.releases.find((r) => r.id === "F-exercise")?.cue).toBeUndefined();
  });

  it("no carry on a meta_probe or a closing turn", () => {
    const state = st(T2DM, "P-distrustful", 18, { "F-exercise": { cappedAtTurn: 17 } });
    const p = policy(T2DM, "P-distrustful", 3);
    expect(ids(p.plan(state, a([], ["meta_probe"]), 0.45).releases)).toEqual([]);
    expect(ids(p.plan(state, a([], ["closing"]), 0.45).releases)).not.toContain("F-exercise");
  });

  it("a carried rapport-gated fact still needs its gate (Sabine's F-family, gate 0.45)", () => {
    const state = st(T2DM, "P-distrustful", 15, { "F-family": { cappedAtTurn: 14 } });
    const p = policy(T2DM, "P-distrustful", 3);
    expect(ids(p.plan(state, a([], ["closed_question"]), 0.3).releases)).not.toContain("F-family");
    expect(ids(p.plan(state, a([], ["closed_question"]), 0.5).releases)).toContain("F-family");
  });
});

describe("#181 brain guard: cap reason, capped list, carry-over", () => {
  const T17 = "Do you smoke or drink alcohol, and how is your diet and activity?";

  it("s6 T17: the fourth proposal is blocked as cap, goes on `capped`, and its topic is deflected as `cap`", () => {
    const r = guard(T2DM, "P-distrustful", 3).plan({
      flags: [],
      state: st(T2DM, "P-distrustful", 17, { "F-thirst": { stage: "full" } }),
      rapport: 0.45,
      utterance: T17,
      analysis: { ...a(["smoking", "alcohol", "diet", "exercise"], ["multi_question"]), source: "llm" },
      decision: dec(
        [["smoking", "smoke"], ["alcohol", "drink alcohol"], ["diet", "diet"], ["exercise", "activity"]],
        [["F-smoking", "full", "smoke"], ["F-alcohol", "full", "drink alcohol"], ["F-diet", "untruth", "diet"], ["F-exercise", "full", "activity"]],
      ),
    });
    expect(ids(r.plan.releases)).toEqual(["F-smoking", "F-alcohol", "F-diet"]);
    expect(r.plan.capped).toEqual(["F-exercise"]);
    expect(r.plan.deflections).toEqual([{ topic: "exercise", reason: "cap" }]);
    expect(r.events).toContain("release_blocked:F-exercise:cap");
  });

  it("s3 T2 (Tom): a capped F-thirst on associated_symptoms gives `cap`, not the rapport_too_low of the gated F-wound", () => {
    const r = guard(T2DM, "P-impatient", 2).plan({
      flags: [],
      state: st(T2DM, "P-impatient", 2, { "F-fatigue": { stage: "full" } }),
      rapport: 0.5,
      utterance: "Has your weight changed at all, and have you noticed being more thirsty or going to the toilet more often?",
      analysis: { ...a(["weight", "urination", "associated_symptoms"], ["multi_question"]), source: "llm" },
      decision: dec(
        [["weight", "weight"], ["urination", "going to the toilet"], ["associated_symptoms", "more thirsty"]],
        [["F-weight", "full", "weight"], ["F-urine", "full", "going to the toilet"], ["F-thirst", "full", "more thirsty"]],
      ),
    });
    expect(ids(r.plan.releases)).toEqual(["F-weight", "F-urine"]);
    // F-vision: the rule floor's teaching point on the same asked topic, also dropped by the cap, so carried too.
    expect(r.plan.capped).toEqual(["F-thirst", "F-vision"]);
    expect(r.events).toEqual(expect.arrayContaining(["release_blocked:F-thirst:cap", "release_blocked:F-vision:cap"]));
    expect(r.plan.deflections).toEqual([{ topic: "associated_symptoms", reason: "cap" }]);
  });

  it("s6 T18: the carried fact goes first (`carry_over:<id>`); the brain proposing it again is no duplicate block", () => {
    const state = st(T2DM, "P-distrustful", 18, {
      "F-smoking": { stage: "full" },
      "F-alcohol": { stage: "full" },
      "F-diet": { stage: "untruth", spokenAtTurn: 17 },
      "F-exercise": { cappedAtTurn: 17 },
    });
    const r = guard(T2DM, "P-distrustful", 3).plan({
      flags: [],
      state,
      rapport: 0.45,
      utterance: "Do you take any medication? And what about exercise?",
      analysis: { ...a(["medication"], ["multi_question"]), source: "llm" },
      decision: dec([["medication", "medication"]], [["F-meds", "full", "medication"], ["F-exercise", "full", "exercise"]]),
    });
    expect(ids(r.plan.releases)).toEqual(["F-exercise", "F-meds"]);
    expect(r.plan.releases[0]?.cue).toBe(CARRY_CUE);
    expect(r.events).toContain("carry_over:F-exercise");
    expect(r.events.some((e) => e.startsWith("release_blocked:F-exercise"))).toBe(false);
  });

  it("s5 T2 (Mr Klein): one carried fact first, the brain's new fact next, the second carried fact capped again", () => {
    const state = st(PNEU, "P-withdrawn", 2, {
      "F-cough": { stage: "full" },
      "F-fever": { stage: "full" },
      "F-onset": { cappedAtTurn: 1 },
      "F-breath": { cappedAtTurn: 1 },
    });
    const r = guard(PNEU, "P-withdrawn", 2).plan({
      flags: [],
      state,
      rapport: 0.29,
      utterance: "Any allergies?",
      analysis: { ...a(["allergies"], ["closed_question"]), source: "llm" },
      decision: dec([["allergies", "allergies"]], [["F-allergy", "full", "allergies"]], ["closed_question"]),
    });
    expect(ids(r.plan.releases)).toEqual(["F-onset", "F-allergy"]);
    expect(r.plan.capped).toEqual(["F-breath"]);
    expect(r.events).toEqual(expect.arrayContaining(["carry_over:F-onset", "release_blocked:F-breath:cap"]));
  });

  it("a brain `cap` deflection is dropped (engine-made only)", () => {
    const decision = dec([["exercise", "activity"]], []);
    decision.deflections = [{ topic: "exercise", reason: "cap" }];
    const r = guard(T2DM, "P-distrustful", 3).plan({
      flags: [],
      state: st(T2DM, "P-distrustful", 5),
      rapport: 0.45,
      utterance: "How is your activity?",
      analysis: { ...a(["exercise"]), source: "llm" },
      decision,
    });
    expect(r.events).toContain("deflection_dropped:exercise:cap");
    expect(r.plan.deflections.some((d) => d.reason === "cap")).toBe(false);
  });
});

describe("#181 brain guard: carry-over with the rule floor", () => {
  it("a carried teaching point that does not fit first and is asked again is handled once (no duplicate release, cap or event)", () => {
    // Mr Klein, cap 2: two carried key facts; the student asks about breathing again (F-breath's topic) and nothing else.
    const state = st(PNEU, "P-withdrawn", 2, { "F-onset": { cappedAtTurn: 1 }, "F-breath": { cappedAtTurn: 1 } });
    const r = guard(PNEU, "P-withdrawn", 2).plan({
      flags: [],
      state,
      rapport: 0.29,
      utterance: "And your breathing?",
      analysis: { ...a(["breathing"], ["closed_question"]), source: "llm" },
      decision: dec([["breathing", "breathing"]], [], ["closed_question"]),
    });
    // F-onset carried first; the floor fills the last slot with F-chestpain (also on breathing) and caps F-breath.
    expect(ids(r.plan.releases)).toEqual(["F-onset", "F-chestpain"]);
    expect(r.plan.capped).toEqual(["F-breath"]);
    expect(r.events.filter((e) => e === "release_blocked:F-breath:cap")).toHaveLength(1);
  });
});
