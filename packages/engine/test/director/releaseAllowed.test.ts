/**
 * T-CM2 S1.3 / S1.2c: the shared predicate `isReleaseAllowed` (rule policy + brain guard), hard rules for teaching
 * points (D-CM18/D-CM19), `gateRapport` (#31). Table tests per block rule plus exhaustive property checks over every
 * teaching point of all cases and personas (deterministic, no library).
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { FactStage, MvpCaseFile, PersonaId, QuestionTopic, StudentAct, TurnAnalysis } from "@vip/shared";
import { isTeachingPoint, parseTrigger, QUESTION_TOPICS, rapportGateOf, rapportGateOfFact, topicsOfFact } from "../../src/director/caseView.js";
import { RuleDisclosurePolicy } from "../../src/director/policy.js";
import { gateRapportOf, nextGateRapport, ReleaseRules, resolveTriggersOf } from "../../src/director/releaseAllowed.js";
import { a, loadCase, st } from "./policyFixtures.js";

let CASES: MvpCaseFile[] = [];
let ANGINA: MvpCaseFile;
let T2DM: MvpCaseFile;
beforeAll(async () => {
  CASES = await Promise.all(["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"].map(loadCase));
  [ANGINA, , T2DM] = CASES as [MvpCaseFile, MvpCaseFile, MvpCaseFile];
});

const STAGES: FactStage[] = ["hidden", "vague", "full", "untruth", "corrected"];
const TRIGGER_ACTS: StudentAct[] = [
  "open_question", "empathy_statement", "summary", "closing", "asks_medication_list", "points_out_discrepancy",
];
const RAPPORTS = [0, 0.3, 0.55, 0.6, 0.65, 0.7, 1];

describe("isReleaseAllowed — one verdict per block rule (angina, Frank)", () => {
  const s = () => st(ANGINA, "P-downplayer", 4);
  const rules = () => new ReleaseRules(ANGINA, "P-downplayer");
  it.each([
    ["F-nope", "full", ["smoking"], [], "unknown_id"],
    ["F-alcohol", "corrected", ["alcohol"], [], "illegal_step"],
    ["F-smoking", "full", ["smoking"], [], "illegal_step"],
    ["F-alcohol", "full", ["alcohol"], [], "illegal_step"],
    ["F-radiation", "full", ["onset"], [], "no_trigger"],
    ["F-radiation", "full", [], ["meta_probe", "open_question"], "no_trigger"],
    ["F-pain", "full", [], ["meta_probe", "open_question"], "no_trigger"],
    ["F-radiation", "full", ["pain_radiation"], ["meta_probe"], "no_trigger"],
  ] as [string, FactStage, QuestionTopic[], StudentAct[], string][])("%s → %s blocked: %s", (id, toStage, topics, acts, rule) => {
    expect(rules().isReleaseAllowed(s(), a(topics, acts), 0.9, id, toStage)).toEqual({ ok: false, rule });
  });

  it("rapport_gate and caught_when", () => {
    const t2 = new ReleaseRules(T2DM, "P-impatient");
    expect(t2.isReleaseAllowed(st(T2DM, "P-impatient", 3), a(["associated_symptoms"]), 0.59, "F-wound", "full")).toEqual({
      ok: false,
      rule: "rapport_gate",
    });
    const caught = st(ANGINA, "P-downplayer", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    // #193 (D-CM82): Frank's caughtWhen gate is 0.65 (was 0.55).
    expect(rules().isReleaseAllowed(caught, a(["alcohol"]), 0.64, "F-alcohol", "corrected")).toEqual({ ok: false, rule: "caught_when" });
    expect(rules().isReleaseAllowed(caught, a(["alcohol"]), 0.65, "F-alcohol", "corrected")).toMatchObject({ ok: true });
    const sameTurn = st(ANGINA, "P-downplayer", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 6 } });
    expect(rules().isReleaseAllowed(sameTurn, a(["alcohol"]), 1, "F-alcohol", "corrected")).toEqual({ ok: false, rule: "caught_when" });
  });

  it("an untruth never comes out unprompted (no open-question / spontaneous route)", () => {
    const c = structuredClone(ANGINA) as MvpCaseFile;
    const alcohol = c.medical.facts.find((f) => f.id === "F-alcohol");
    if (!alcohol) throw new Error("F-alcohol missing");
    alcohol.reveal = "open_question";
    const r = new ReleaseRules(c, "P-downplayer");
    expect(r.isReleaseAllowed(st(c, "P-downplayer", 2), a([], ["open_question"]), 1, "F-alcohol", "untruth")).toEqual({
      ok: false,
      rule: "no_trigger",
    });
  });

  it("brain-decided addressing (D-CM18) passes the trigger, steps and gates still apply", () => {
    expect(rules().isReleaseAllowed(s(), a(["onset"]), 0.4, "F-work", "full", { addressed: true })).toMatchObject({ ok: true });
    expect(rules().isReleaseAllowed(s(), a(["onset"]), 0.4, "F-smoking", "full", { addressed: true })).toEqual({
      ok: false,
      rule: "illegal_step",
    });
    const t2 = new ReleaseRules(T2DM, "P-impatient");
    expect(t2.isReleaseAllowed(st(T2DM, "P-impatient", 3), a([]), 0.4, "F-wound", "full", { addressed: true })).toEqual({
      ok: false,
      rule: "rapport_gate",
    });
    expect(rules().isReleaseAllowed(s(), a([], ["meta_probe"]), 1, "F-work", "full", { addressed: true })).toEqual({
      ok: false,
      rule: "no_trigger",
    });
    // ICE too, even when its topic was asked (review of 7dead7e, probe 2: Linda I-concern)
    const linda = new ReleaseRules(ANGINA, "P-worrier");
    expect(linda.isIceReleaseAllowed(st(ANGINA, "P-worrier", 4), a(["concerns"], ["meta_probe", "empathy_statement"]), 1, "I-concern")).toEqual({
      ok: false,
      rule: "no_trigger",
    });
  });
});

describe("gateRapport (#31): one gate input", () => {
  it("gateRapportOf = min(rapport, gateRapport), rapport when unset", () => {
    expect(gateRapportOf({}, 0.7)).toBe(0.7);
    expect(gateRapportOf({ gateRapport: 0.5 }, 0.7)).toBe(0.5);
    expect(gateRapportOf({ gateRapport: 0.9 }, 0.7)).toBe(0.7);
  });

  it("a brain-inflated rapport does not open Frank's 0.55 lie gate while gateRapport is low; does once both are high", () => {
    const p = new RuleDisclosurePolicy(ANGINA, "P-downplayer", { maxSentences: 2 });
    const s = (gateRapport?: number) =>
      st(ANGINA, "P-downplayer", 7, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } }, {},
        gateRapport === undefined ? {} : { gateRapport });
    expect(p.plan(s(), a(["alcohol"]), 0.75).releases.map((r) => r.toStage)).toEqual(["corrected"]);
    expect(p.plan(s(0.5), a(["alcohol"]), 0.75).releases).toEqual([]);
    expect(p.plan(s(0.72), a(["alcohol"]), 0.75).releases.map((r) => r.toStage)).toEqual(["corrected"]);
    expect(p.plan(s(0.72), a(["alcohol"]), 0.5).releases).toEqual([]);
  });

  it("#114 float fix: 0.35 + two warm turns is exactly 0.55 and meets a 0.55 gate", () => {
    const g = nextGateRapport(nextGateRapport(0.35, a([], ["empathy_statement"])), a([], ["reassurance"]));
    expect(g).toBe(0.55);
    expect(g < 0.55).toBe(false);
  });

  it("nextGateRapport: +0.1 once per turn on rule empathy / reassurance, never down, capped at 1", () => {
    expect(nextGateRapport(0.35, a([], ["empathy_statement"]))).toBeCloseTo(0.45, 10);
    expect(nextGateRapport(0.35, a([], ["empathy_statement", "reassurance"]))).toBeCloseTo(0.45, 10);
    expect(nextGateRapport(0.35, a([], ["reassurance"]))).toBeCloseTo(0.45, 10);
    expect(nextGateRapport(0.35, a([], ["jargon", "closed_question"]))).toBe(0.35);
    expect(nextGateRapport(0.95, a([], ["empathy_statement"]))).toBe(1);
  });

  it("rapport-gated ICE reads the same value (Frank I-concern, gate 0.6)", () => {
    const p = new RuleDisclosurePolicy(ANGINA, "P-downplayer", { maxSentences: 2 });
    const s = (gateRapport?: number) => st(ANGINA, "P-downplayer", 8, {}, {}, gateRapport === undefined ? {} : { gateRapport });
    expect(p.plan(s(), a([], ["empathy_statement"]), 0.65).iceReleases.map((r) => r.id)).toEqual(["I-concern"]);
    expect(p.plan(s(0.4), a([], ["empathy_statement"]), 0.65).iceReleases).toEqual([]);
  });
});

/**
 * Analyses to sweep: empty, each topic of the case alone, each trigger act alone (with and without a topic of the
 * fact), and meta_probe variants.
 * @param topics Topics to use.
 * @returns Analyses.
 */
function sweep(topics: QuestionTopic[]): TurnAnalysis[] {
  const out: TurnAnalysis[] = [a()];
  for (const t of topics) {
    out.push(a([t]), a([t], ["meta_probe"]));
    for (const act of TRIGGER_ACTS) out.push(a([t], [act]));
  }
  for (const act of TRIGGER_ACTS) out.push(a([], [act]), a([], [act, "meta_probe"]));
  return out;
}

describe("teaching points — properties over every case, persona, stage, analysis and rapport", () => {
  it("no skipped stage; hidden never comes out without a trigger; gates and caughtWhen hold; meta_probe blocks", () => {
    let checked = 0;
    let allowed = 0;
    for (const c of CASES) {
      for (const persona of c.personas) {
        const rules = new ReleaseRules(c, persona.id as PersonaId);
        const teaching = rules.facts.filter(isTeachingPoint);
        for (const fact of teaching) {
          const topics = topicsOfFact(fact);
          const analyses = sweep([...topics, "travel"]);
          for (const stage of STAGES) {
            for (const turn of [1, 2, 5]) {
              for (const prevAddressed of [false, true]) {
                const state = st(c, persona.id, turn, {
                  [fact.id]: { stage, spokenAtTurn: stage === "hidden" ? undefined : turn - 1, addressedTurns: prevAddressed ? [turn - 1] : [] },
                });
                for (const analysis of analyses) {
                  for (const gate of RAPPORTS) {
                    for (const toStage of STAGES.filter((x) => x !== "hidden")) {
                      const v = rules.isReleaseAllowed(state, analysis, gate, fact.id, toStage);
                      checked += 1;
                      if (!v.ok) continue;
                      allowed += 1;
                      // 1. legal single step only
                      expect(toStage).toBe(rules.nextStage(fact, stage));
                      const topicHit = topics.some((t) => analysis.topics.includes(t));
                      // 2. meta_probe: nothing at all that turn (D-CM17)
                      expect(analysis.acts.includes("meta_probe")).toBe(false);
                      if (stage === "hidden") {
                        const actHit = (fact.triggers ?? []).some((t) => {
                          const p = parseTrigger(t);
                          return p.kind === "act" && analysis.acts.includes(p.act);
                        });
                        const reveal = rules.revealOf(fact);
                        const unprompted =
                          !fact.untruth &&
                          ((reveal === "spontaneous" && turn <= 1) ||
                            (reveal === "open_question" && analysis.acts.includes("open_question")));
                        // 3. a hidden teaching point needs its trigger
                        expect(topicHit || actHit || unprompted).toBe(true);
                        // 4. rapport gate (needs an address, never the unprompted route)
                        const g = rapportGateOfFact(fact);
                        if (g !== undefined) {
                          expect(gate).toBeGreaterThanOrEqual(g);
                          expect(topicHit || actHit).toBe(true);
                        }
                      }
                      if (toStage === "corrected") {
                        // 5. caughtWhen: its gate holds and one of its other triggers fired
                        const triggers = resolveTriggersOf(fact);
                        const g = rapportGateOf(triggers);
                        if (g !== undefined) expect(gate).toBeGreaterThanOrEqual(g);
                        const fired = triggers.some((t) => {
                          const p = parseTrigger(t);
                          if (p.kind === "follow_up" || p.kind === "specific_question") return analysis.topics.includes(p.topic);
                          return p.kind === "act" && analysis.acts.includes(p.act) && (topicHit || prevAddressed);
                        });
                        expect(fired).toBe(true);
                      }
                      if (toStage === "full" && stage === "vague") expect(topicHit).toBe(true);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(allowed).toBeGreaterThan(100);
  }, 30_000);

  it("plan caps hold for every persona on every single topic and on all topics at once", () => {
    for (const c of CASES) {
      for (const persona of c.personas) {
        for (const maxSentences of [1, 2, 4]) {
          const p = new RuleDisclosurePolicy(c, persona.id as PersonaId, { maxSentences });
          const cap = Math.min(3, maxSentences);
          for (const turn of [0, 1, 3]) {
            for (const analysis of [a([...QUESTION_TOPICS], ["open_question"]), a([], ["open_question"]), a()]) {
              const plan = p.plan(st(c, persona.id, turn), turn === 0 ? a() : analysis, 1);
              expect(plan.releases.length).toBeLessThanOrEqual(cap);
              if (turn === 0) {
                expect(plan.releases.length).toBeLessThanOrEqual(1);
                expect(plan.iceReleases.length).toBeLessThanOrEqual(1);
              }
              expect(new Set(plan.releases.map((r) => r.id)).size).toBe(plan.releases.length);
            }
          }
        }
      }
    }
  });
});
