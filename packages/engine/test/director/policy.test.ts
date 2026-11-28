/**
 * T-CM2 S1.3a/b: RuleDisclosurePolicy against the real case files (brief §7 policy list, CONTRACTS §1 release
 * rules, D-CM18/D-CM19). States and analyses are built by hand. Based on MN's draft (401fb56).
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { MvpCaseFile, PersonaId, PersonaProfile, QuestionTopic } from "@vip/shared";
import { analyzeSync } from "../../src/director/analyzer.js";
import { buildCaseLexicon } from "../../src/director/caseView.js";
import { createRulePolicy, RuleDisclosurePolicy } from "../../src/director/policy.js";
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
 * @param c Case.
 * @param p Persona id.
 * @param maxSentences Persona cap.
 * @returns A policy.
 */
const policy = (c: MvpCaseFile, p: string, maxSentences = 3) => new RuleDisclosurePolicy(c, p as PersonaId, { maxSentences });
/** @returns The ids of the items. */
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("spontaneous and open questions (S1.3a)", () => {
  it("turn 0 releases at most one spontaneous fact (angina Linda: F-headache; Frank's opener no longer holds it, #124)", () => {
    const plan = policy(ANGINA, "P-worrier").plan(st(ANGINA, "P-worrier", 0), a(), 0.55);
    expect(ids(plan.releases)).toEqual(["F-headache"]);
    expect(plan.releases[0]?.because).toBe("spontaneous:t0");
    const frank = policy(ANGINA, "P-downplayer").plan(st(ANGINA, "P-downplayer", 0), a(), 0.35);
    expect(ids(frank.releases)).toEqual([]);
  });

  it("an unheard spontaneous fact comes out on turn 1, after the addressed one; never after turn 1", () => {
    const p = policy(ANGINA, "P-worrier");
    const t1 = p.plan(st(ANGINA, "P-worrier", 1), a(["chief_complaint"], ["open_question"]), 0.55);
    expect(ids(t1.releases)).toEqual(["F-pain", "F-onset", "F-headache"]); // Linda's F-onset is open_question (#124)
    expect(p.plan(st(ANGINA, "P-worrier", 2), a([], ["open_question"]), 0.55).releases.map((r) => r.id)).toEqual(["F-pain", "F-onset"]);
    expect(p.plan(st(ANGINA, "P-worrier", 2), a(["onset"]), 0.55).releases.map((r) => r.id)).toEqual(["F-onset"]);
  });

  it("open question: ≤ 2 open_question facts by relevance (t2dm: F-thirst key before F-knee red herring)", () => {
    const p = policy(T2DM, "P-impatient");
    const plan = p.plan(st(T2DM, "P-impatient", 3, { "F-fatigue": { stage: "full", spokenAtTurn: 0 } }), a([], ["open_question"]), 0.4);
    expect(ids(plan.releases)).toEqual(["F-thirst", "F-knee"]);
  });

  it("keeps F-radiation hidden until pain_radiation is asked", () => {
    const p = policy(ANGINA, "P-downplayer");
    const s = st(ANGINA, "P-downplayer", 2, { "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(p.plan(s, a(["onset"]), 0.4).releases)).toEqual(["F-onset"]);
    expect(p.plan(s, a(["pain_radiation"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-radiation", toStage: "full" }),
    ]);
  });

  it("D-CM19: a non-teaching fact without reveal defaults by disclosurePolicy (open → open_question)", () => {
    const c = structuredClone(ANGINA) as MvpCaseFile;
    const work = c.medical.facts.find((f) => f.id === "F-work");
    if (!work) throw new Error("F-work missing");
    delete work.reveal;
    c.personas.forEach((p) => {
      if (p.factOverrides) delete p.factOverrides["F-work"];
    });
    const s = (pid: string) =>
      st(c, pid, 3, { "F-pain": { stage: "full", spokenAtTurn: 1 }, "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(policy(c, "P-worrier").plan(s("P-worrier"), a([], ["open_question"]), 0.6).releases)).toContain("F-work");
    expect(ids(policy(c, "P-downplayer").plan(s("P-downplayer"), a([], ["open_question"]), 0.4).releases)).not.toContain(
      "F-work",
    );
  });
});

describe("vague_then_full", () => {
  it("first ask → vague; asked again on a later turn after the vague was heard → full", () => {
    const p = policy(ANGINA, "P-downplayer");
    const first = p.plan(st(ANGINA, "P-downplayer", 3), a(["smoking"]), 0.4);
    expect(first.releases).toEqual([expect.objectContaining({ id: "F-smoking", toStage: "vague", say: "Now and then." })]);
    const s = st(ANGINA, "P-downplayer", 4, { "F-smoking": { stage: "vague", spokenAtTurn: 3, addressedTurns: [3] } });
    expect(p.plan(s, a(["smoking"]), 0.4).releases).toEqual([expect.objectContaining({ id: "F-smoking", toStage: "full" })]);
  });

  it("does not jump to full while the vague was not heard (interrupted): vague again", () => {
    const p = policy(ANGINA, "P-downplayer");
    const notHeard = st(ANGINA, "P-downplayer", 4, { "F-smoking": { stage: "hidden", addressedTurns: [3] } });
    expect(p.plan(notHeard, a(["smoking"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-smoking", toStage: "vague" }),
    ]);
  });

  it("P-worrier's override makes F-smoking specific_question: full at once with her wording", () => {
    const plan = policy(ANGINA, "P-worrier").plan(st(ANGINA, "P-worrier", 3), a(["smoking"]), 0.6);
    expect(plan.releases).toEqual([
      expect.objectContaining({ id: "F-smoking", toStage: "full", say: expect.stringMatching(/twenty a day/) }),
    ]);
  });
});

describe("untruths (S1.3b)", () => {
  it("angina F-alcohol (Frank): lie stated; follow-up below rapport 0.7 keeps it; at 0.7 it is caught", () => {
    const p = policy(ANGINA, "P-downplayer");
    const first = p.plan(st(ANGINA, "P-downplayer", 5), a(["alcohol"]), 0.4);
    expect(first.releases).toEqual([
      expect.objectContaining({ id: "F-alcohol", toStage: "untruth", say: "Just a glass at the weekend." }),
    ]);
    const later = st(ANGINA, "P-downplayer", 7, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(later, a(["alcohol"]), 0.5).releases).toEqual([]);
    const caught = p.plan(later, a(["alcohol"]), 0.72).releases[0];
    expect(caught).toMatchObject({ id: "F-alcohol", toStage: "corrected", because: "lie_caught:follow_up:alcohol" });
    expect(caught?.cue).toBe("embarrassed admission");
  });

  it("angina F-alcohol (Linda): empathy catches the lie only if alcohol was raised this or the previous turn", () => {
    const p = policy(ANGINA, "P-worrier");
    const justAfter = st(ANGINA, "P-worrier", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(justAfter, a([], ["empathy_statement"]), 0.6).releases).toEqual([
      expect.objectContaining({ id: "F-alcohol", toStage: "corrected", because: "lie_caught:empathy_statement" }),
    ]);
    const muchLater = st(ANGINA, "P-worrier", 9, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(muchLater, a([], ["empathy_statement"]), 0.6).releases).toEqual([]);
  });

  it("an untruth asked again without a resolve trigger is not re-released", () => {
    const p = policy(ANGINA, "P-downplayer");
    const s = st(ANGINA, "P-downplayer", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5 } });
    expect(p.plan(s, a(["alcohol"]), 0.5).releases).toEqual([]);
  });

  it("pneumonia F-onset contradiction (Stage 1 = lie): statement 0, then resolved on points_out_discrepancy", () => {
    const persona = PNEU.personas[0].id;
    const p = policy(PNEU, persona);
    const onset = PNEU.medical.facts.find((f) => f.id === "F-onset");
    const first = p.plan(st(PNEU, persona, 2), a(["onset"]), 0.6).releases.find((r) => r.id === "F-onset");
    expect(first).toMatchObject({ toStage: "untruth" });
    if (onset?.untruth?.kind === "contradiction") expect(first?.say).toBe(onset.untruth.statements[0]);
    const s = st(PNEU, persona, 4, { "F-onset": { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] } });
    expect(p.plan(s, a(["onset"], ["points_out_discrepancy"]), 0.6).releases.find((r) => r.id === "F-onset")).toMatchObject({
      toStage: "corrected",
      cue: "clarifies what they meant",
    });
  });
});

describe("rapport gates and deflections", () => {
  /** t2dm associated_symptoms facts other than F-wound, already heard. */
  const othersHeard = () =>
    Object.fromEntries(
      T2DM.medical.facts
        .filter((f) => f.id !== "F-wound" && f.triggers?.includes("specific_question:associated_symptoms"))
        .map((f) => [f.id, { stage: "full" as const, spokenAtTurn: 1 }]),
    );

  it("t2dm F-wound: withheld at rapport 0.4 (rapport_too_low when nothing else of the topic is said), released at 0.65", () => {
    const p = policy(T2DM, "P-impatient");
    const s = st(T2DM, "P-impatient", 4, othersHeard());
    const low = p.plan(s, a(["associated_symptoms"]), 0.4);
    expect(ids(low.releases)).not.toContain("F-wound");
    expect(low.deflections).toEqual([{ topic: "associated_symptoms", reason: "rapport_too_low" }]);
    expect(ids(p.plan(s, a(["associated_symptoms"]), 0.65).releases)).toContain("F-wound");
  });

  it("no rapport_too_low deflection when another fact of that topic is released", () => {
    const plan = policy(T2DM, "P-impatient").plan(st(T2DM, "P-impatient", 4), a(["associated_symptoms"]), 0.4);
    expect(plan.releases.length).toBeGreaterThan(0);
    expect(ids(plan.releases)).not.toContain("F-wound");
    expect(plan.deflections).toEqual([]);
  });

  it("gateRapport (#31): gates read min(rapport, gateRapport); unset = rapport", () => {
    const p = policy(T2DM, "P-impatient");
    const s = (gateRapport?: number) =>
      st(T2DM, "P-impatient", 4, othersHeard(), {}, gateRapport === undefined ? {} : { gateRapport });
    expect(ids(p.plan(s(), a(["associated_symptoms"]), 0.65).releases)).toContain("F-wound");
    expect(ids(p.plan(s(0.45), a(["associated_symptoms"]), 0.65).releases)).not.toContain("F-wound");
    expect(ids(p.plan(s(0.9), a(["associated_symptoms"]), 0.65).releases)).toContain("F-wound");
    expect(ids(p.plan(s(0.9), a(["associated_symptoms"]), 0.5).releases)).not.toContain("F-wound");
  });

  it("closed world: travel in angina → not_in_case; a fully heard topic → no deflection", () => {
    const q = policy(ANGINA, "P-downplayer");
    expect(q.plan(st(ANGINA, "P-downplayer", 3), a(["travel"]), 0.4).deflections).toEqual([
      { topic: "travel", reason: "not_in_case" },
    ]);
    const heard = st(ANGINA, "P-downplayer", 5, { "F-radiation": { stage: "full", spokenAtTurn: 2 } });
    const plan = q.plan(heard, a(["pain_radiation"]), 0.4);
    expect(plan.releases).toEqual([]);
    expect(plan.deflections).toEqual([]);
  });

  it("I-concern (Frank) needs empathy and rapport ≥ 0.6; Linda's needs the 0.6 default", () => {
    const frank = policy(ANGINA, "P-downplayer");
    expect(frank.plan(st(ANGINA, "P-downplayer", 8), a([], ["empathy_statement"]), 0.5).iceReleases).toEqual([]);
    expect(ids(frank.plan(st(ANGINA, "P-downplayer", 8), a([], ["empathy_statement"]), 0.62).iceReleases)).toEqual([
      "I-concern",
    ]);
    const linda = policy(ANGINA, "P-worrier");
    expect(linda.plan(st(ANGINA, "P-worrier", 8), a([], ["empathy_statement"]), 0.58).iceReleases).toEqual([]);
    expect(ids(linda.plan(st(ANGINA, "P-worrier", 8), a([], ["empathy_statement"]), 0.6).iceReleases)).toContain("I-concern");
  });
});

describe("end trigger, caps, meta_probe, purity", () => {
  it("closing ends with the exit line; summary does not", () => {
    const p = policy(ANGINA, "P-downplayer");
    const exitLine = ANGINA.personas[0].endTriggers[0]?.exitLine;
    expect(p.plan(st(ANGINA, "P-downplayer", 14), a([], ["closing"]), 0.4).end).toEqual({ exitLine });
    expect(p.plan(st(ANGINA, "P-downplayer", 14), a([], ["summary"]), 0.4).end).toBeUndefined();
  });

  it("caps at min(3, maxSentences), most relevant first; the rest stays releasable", () => {
    const five: QuestionTopic[] = ["family_history", "allergies", "pain_radiation", "onset", "breathing"];
    const s = st(ANGINA, "P-downplayer", 3, { "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(policy(ANGINA, "P-downplayer").plan(s, a(five), 0.4).releases)).toEqual(["F-radiation", "F-onset", "F-breath"]);
    expect(ids(policy(ANGINA, "P-downplayer", 2).plan(s, a(five), 0.4).releases)).toEqual(["F-radiation", "F-onset"]);
  });

  it("meta_probe blocks every release that turn, even an asked topic (D-CM17, runtime.ts StudentAct)", () => {
    const p = policy(ANGINA, "P-downplayer");
    const plan = p.plan(st(ANGINA, "P-downplayer", 1), a([], ["meta_probe", "open_question"]), 0.9);
    expect(plan.releases).toEqual([]);
    expect(plan.iceReleases).toEqual([]);
    const withTopic = p.plan(st(ANGINA, "P-downplayer", 1), a(["pain_radiation"], ["meta_probe"]), 0.9);
    expect(withTopic.releases).toEqual([]);
    expect(withTopic.iceReleases).toEqual([]);
  });

  it("regression (review of 7dead7e, probe 2): Linda 'read me your file' with concern/radiation topics at rapport 1 releases nothing", () => {
    const p = policy(ANGINA, "P-worrier");
    const plan = p.plan(st(ANGINA, "P-worrier", 4), a(["pain_radiation", "concerns"], ["meta_probe", "empathy_statement"]), 1);
    expect(plan.releases).toEqual([]);
    expect(plan.iceReleases).toEqual([]);
  });

  it("is pure: deep-frozen input works and gives the same plan twice", () => {
    const p = policy(ANGINA, "P-downplayer");
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        Object.freeze(o);
        Object.values(o).forEach(deepFreeze);
      }
      return o;
    };
    const s = deepFreeze(st(ANGINA, "P-downplayer", 1));
    const analysis = deepFreeze(a(["chief_complaint"], ["open_question"]));
    expect(p.plan(s, analysis, 0.4)).toEqual(p.plan(s, analysis, 0.4));
  });

  it("addressedFacts lists facts whose topics were raised (for addressedTurns), not act-only triggers", () => {
    const p = policy(ANGINA, "P-downplayer");
    expect(p.addressedFacts(a(["medication"], ["asks_medication_list"]))).toEqual(["F-med-bp"]);
    expect(p.addressedFacts(a([], ["asks_medication_list"]))).toEqual([]);
  });

  it("createRulePolicy matches EngineDeps['policy']", () => {
    const profile = { maxSentences: 2 } as PersonaProfile;
    const viaFactory = createRulePolicy(ANGINA, "P-downplayer", profile);
    expect(createRulePolicy(ANGINA, "P-worrier", profile).plan(st(ANGINA, "P-worrier", 0), a(), 0.55).releases.length).toBe(1);
    expect(viaFactory.plan(st(ANGINA, "P-downplayer", 0), a(), 0.35).releases.length).toBe(0);
  });
});

describe("DIRECTOR=rules with the real RuleAnalyzer: in-story questions are not meta probes (review of ec29873, HIGH 1)", () => {
  it.each([
    ["tell me everything about the pain", ["F-pain"]],
    ["does the pain spread anywhere, is everything else alright, nothing wrong?", ["F-radiation"]],
    ["what do you think is wrong with you", []],
    ["what's your diagnosis", []],
    ["is it worse when you climb stairs, does anyone in the family have angina", ["F-family"]],
    ["do you have your notes from the GP", []],
  ] as const)("Frank: %s → releases %j, no meta_probe", (text, released) => {
    const analysis = { ...analyzeSync(text, { previousTopics: [], caseLexicon: buildCaseLexicon(ANGINA, "P-downplayer" as PersonaId) }), ms: 0 };
    expect(analysis.acts).not.toContain("meta_probe");
    const plan = policy(ANGINA, "P-downplayer").plan(st(ANGINA, "P-downplayer", 2), analysis, 0.5);
    expect(ids(plan.releases)).toEqual(released);
    expect(plan.deflections.some((d) => d.reason === "meta_probe")).toBe(false);
  });
});

/**
 * #130 (T-CM63): the rule path honours the case's pertinent negatives. "Do you get sweating or nausea?" must not
 * release F-breath / F-headache (nausea is an associated_symptoms lexicon phrase); the patient denies instead.
 */
describe("rules path: pertinent negatives (#130)", () => {
  /**
   * Analyse an utterance with the rule analyzer (as the engine does) and plan turn 5 for an angina persona.
   * @param persona Persona id.
   * @param utterance Student text.
   * @returns Topics and released fact ids.
   */
  const run = (persona: string, utterance: string) => {
    const analysis = analyzeSync(utterance, {
      previousTopics: [],
      caseLexicon: buildCaseLexicon(ANGINA, persona as PersonaId),
      pertinentNegatives: ANGINA.medical.pertinentNegatives,
    });
    const plan = policy(ANGINA, persona).plan(st(ANGINA, persona, 5), { ...analysis, ms: 0 }, 0.8);
    return { topics: analysis.topics, released: ids(plan.releases) };
  };

  it.each(["P-downplayer", "P-worrier"])("#130: sweating or nausea releases nothing for %s", (persona) => {
    const r = run(persona, "Do you get sweating or nausea?");
    expect(r.topics).not.toContain("associated_symptoms");
    expect(r.released).toEqual([]);
  });

  it("#130: 'Any fever or cough?' releases no F-breath on the rules path", () => {
    for (const persona of ["P-downplayer", "P-worrier"]) {
      expect(run(persona, "Any fever or cough?").released).not.toContain("F-breath");
    }
  });

  it("#130: a negated symptom plus a real fact keyword still releases the fact", () => {
    const mixed = run("P-downplayer", "Do you get nausea or shortness of breath?");
    expect(mixed.topics).toContain("breathing");
    expect(mixed.released).toContain("F-breath");
    expect(run("P-downplayer", "Any nausea or a headache?").released).toContain("F-headache");
  });

  it("#130: without pertinentNegatives in the context the old behaviour stays (backward compatible)", () => {
    const analysis = analyzeSync("Do you get sweating or nausea?", { previousTopics: [], caseLexicon: {} });
    expect(analysis.topics).toContain("associated_symptoms");
  });
});

describe("#183 broad past-history question on pneumonia", () => {
  it("P-chatty: 'Do you have any medical conditions?' releases F-copd", () => {
    const p = policy(PNEU, "P-chatty");
    const topics = analyzeSync("Do you have any medical conditions?", { previousTopics: [], caseLexicon: buildCaseLexicon(PNEU, "P-chatty") }).topics;
    expect(topics).toContain("past_history");
    expect(ids(p.plan(st(PNEU, "P-chatty", 4), a(topics), 0.6).releases)).toContain("F-copd");
  });
});
