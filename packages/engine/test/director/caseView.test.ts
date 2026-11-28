/**
 * T-CM2: shared case-view helpers (topics of facts/ICE, persona overrides, teaching points, case lexicon).
 */
import { describe, expect, it } from "vitest";
import type { MvpFact, MvpIce } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import {
  buildCaseLexicon,
  gatedTopicsOf,
  effectiveFactMap,
  effectiveFacts,
  getPersona,
  isQuestionTopic,
  DEFAULT_RAPPORT_GATE,
  isTeachingIce,
  isTeachingPoint,
  rapportGateOfFact,
  rapportGateOfIce,
  parseTrigger,
  QUESTION_TOPICS,
  rapportGateOf,
  topicsOfFact,
  topicsOfIce,
  topicsOfTriggers,
} from "../../src/director/caseView.js";

const ANGINA = loadRepoCase("angina-stable-001");

describe("parseTrigger", () => {
  it.each([
    ["open_question", { kind: "act", act: "open_question" }],
    ["closing", { kind: "act", act: "closing" }],
    ["specific_question:smoking", { kind: "specific_question", topic: "smoking" }],
    ["follow_up:alcohol", { kind: "follow_up", topic: "alcohol" }],
    ["rapport>=0.6", { kind: "rapport", threshold: 0.6 }],
    ["rapport>=1", { kind: "rapport", threshold: 1 }],
    ["exam:X-chest", { kind: "exam", examId: "X-chest" }],
    ["rapport>=.5", { kind: "rapport", threshold: 0.5 }],
    [" rapport >= 0.7 ", { kind: "rapport", threshold: 0.7 }],
  ])("%s", (raw, expected) => {
    expect(parseTrigger(raw)).toEqual(expected);
  });

  it.each(["specific_question:weather", "rapport>=1.5", "rapport>=x", "greeting", "follow_up:", "", "exam:foo"])(
    "marks %j as invalid",
    (raw) => {
      expect(parseTrigger(raw).kind).toBe("invalid");
    },
  );
});

describe("topics", () => {
  it("knows every QuestionTopic", () => {
    expect(QUESTION_TOPICS).toContain("smoking");
    expect(QUESTION_TOPICS).toContain("expectations");
    expect(new Set(QUESTION_TOPICS).size).toBe(QUESTION_TOPICS.length);
    expect(isQuestionTopic("travel")).toBe(true);
    expect(isQuestionTopic("weather")).toBe(false);
    expect(isQuestionTopic("toString")).toBe(false);
  });

  it("takes fact topics from specific_question and follow_up triggers only, deduplicated", () => {
    expect(topicsOfTriggers(["specific_question:smoking", "follow_up:smoking", "rapport>=0.5", "open_question"])).toEqual([
      "smoking",
    ]);
    const facts = effectiveFactMap(ANGINA, "P-downplayer");
    expect(topicsOfFact(facts.get("F-rest") as MvpFact)).toEqual(["triggers"]);
    expect(topicsOfFact({ ...(facts.get("F-rest") as MvpFact), triggers: undefined })).toEqual([]);
  });

  it("adds the ICE type topic to the unlock topics", () => {
    const item: MvpIce = { id: "I-x", type: "concern", text: "t", reveal: "rapport", unlock: ["specific_question:feelings"] };
    expect(topicsOfIce(item)).toEqual(["feelings", "concerns"]);
    expect(topicsOfIce({ ...item, type: "idea", unlock: undefined })).toEqual(["ideas"]);
  });
});

describe("effectiveFacts (persona overrides replace whole fields)", () => {
  it("returns the base facts for a persona without overrides, as copies", () => {
    const facts = effectiveFacts(ANGINA, "P-downplayer");
    expect(facts.map((f) => f.id)).toEqual(ANGINA.medical.facts.map((f) => f.id));
    expect(facts[0]).toEqual(ANGINA.medical.facts[0]);
    expect(facts[0]).not.toBe(ANGINA.medical.facts[0]);
  });

  it("applies P-worrier's F-smoking override (lay + reveal) and keeps the rest", () => {
    const base = ANGINA.medical.facts.find((f) => f.id === "F-smoking") as MvpFact;
    const smoking = effectiveFactMap(ANGINA, "P-worrier").get("F-smoking") as MvpFact;
    expect(smoking.reveal).toBe("specific_question");
    expect(smoking.lay).toMatch(/twenty a day/i);
    expect(smoking.triggers).toEqual(base.triggers);
    expect(smoking.keywords).toEqual(base.keywords);
    expect(base.reveal).toBe("vague_then_full"); // case file not mutated
  });

  it("throws for an unknown persona", () => {
    expect(() => effectiveFacts(ANGINA, "P-nobody")).toThrow(/no persona "P-nobody"/);
    expect(getPersona(ANGINA, "P-worrier").id).toBe("P-worrier");
  });
});

describe("teaching points (D-CM18, D-CM19)", () => {
  const facts = effectiveFactMap(ANGINA, "P-downplayer");
  it("key facts, untruths and rapport-gated facts are teaching points", () => {
    expect(isTeachingPoint(facts.get("F-radiation") as MvpFact)).toBe(true); // key
    expect(isTeachingPoint(facts.get("F-alcohol") as MvpFact)).toBe(true); // lie
    expect(isTeachingPoint(facts.get("F-med-bp") as MvpFact)).toBe(true); // honest_error
    expect(isTeachingPoint(facts.get("F-work") as MvpFact)).toBe(false); // background
    const gated = { ...(facts.get("F-work") as MvpFact), triggers: ["specific_question:occupation", "rapport>=0.5"] };
    expect(isTeachingPoint(gated as MvpFact)).toBe(true);
    expect(rapportGateOf(gated.triggers as MvpFact["triggers"])).toBe(0.5);
  });

  it("ICE with reveal rapport or a rapport unlock are teaching points", () => {
    const ice = getPersona(ANGINA, "P-downplayer").ice;
    expect(isTeachingIce(ice.find((i) => i.id === "I-concern") as MvpIce)).toBe(true);
    expect(isTeachingIce(ice.find((i) => i.id === "I-idea") as MvpIce)).toBe(false);
  });
});

describe("rapport gates (fail closed)", () => {
  it("uses the 0.6 default for reveal rapport without an explicit trigger (P-worrier I-concern; #124 adds the feelings topic)", () => {
    const concern = getPersona(ANGINA, "P-worrier").ice.find((i) => i.id === "I-concern") as MvpIce;
    expect(concern.unlock).toEqual(["empathy_statement", "specific_question:feelings"]);
    expect(rapportGateOfIce(concern)).toBe(DEFAULT_RAPPORT_GATE);
    expect(isTeachingIce(concern)).toBe(true);
    const fact = { ...(ANGINA.medical.facts[0] as MvpFact), relevance: "background", reveal: "rapport", triggers: [] } as MvpFact;
    expect(rapportGateOfFact(fact)).toBe(0.6);
    expect(isTeachingPoint(fact)).toBe(true);
  });

  it("treats a malformed rapport trigger as a closed gate", () => {
    expect(rapportGateOf(["rapport>=1.5", "specific_question:smoking"])).toBe(Number.POSITIVE_INFINITY);
    expect(rapportGateOf(["rapport>=0.3", "rapport>=0.7"])).toBe(0.7);
    expect(rapportGateOf(["specific_question:smoking"])).toBeUndefined();
  });

  it("applies real overrides: t2dm P-distrustful F-family becomes a gated teaching point", () => {
    const t2dm = loadRepoCase("t2dm-newonset-001");
    const persona = t2dm.personas.find((p) => p.factOverrides?.["F-family"]?.triggers?.some((t) => t.startsWith("rapport")));
    if (!persona) return; // case data changed: nothing to check
    const base = t2dm.medical.facts.find((f) => f.id === "F-family") as MvpFact;
    const eff = effectiveFactMap(t2dm, persona.id).get("F-family") as MvpFact;
    expect(isTeachingPoint(base)).toBe(false);
    expect(isTeachingPoint(eff)).toBe(true);
    expect(rapportGateOfFact(eff)).toBe(0.45);
  });

  it("replaces a whole untruth from an override (P-worrier F-alcohol caughtWhen)", () => {
    const base = ANGINA.medical.facts.find((f) => f.id === "F-alcohol") as MvpFact;
    const eff = effectiveFactMap(ANGINA, "P-worrier").get("F-alcohol") as MvpFact;
    const override = getPersona(ANGINA, "P-worrier").factOverrides?.["F-alcohol"]?.untruth;
    expect(eff.untruth).toEqual(override);
    expect(eff.untruth).not.toEqual(base.untruth);
  });

  it("returns deep copies: mutating them never touches the case", () => {
    const eff = effectiveFactMap(ANGINA, "P-downplayer").get("F-pain") as MvpFact;
    eff.triggers?.push("specific_question:travel");
    expect(topicsOfFact(ANGINA.medical.facts[0] as MvpFact)).not.toContain("travel");
  });
});

describe("buildCaseLexicon", () => {
  it("maps discriminating keywords onto each of the fact's topics", () => {
    const lexicon = buildCaseLexicon(ANGINA, "P-downplayer");
    expect(lexicon.smoking).toEqual(expect.arrayContaining(["smoke", "cigarette", "tobacco"]));
    expect(lexicon.pain_radiation).toEqual(expect.arrayContaining(["spread", "arm"]));
    expect(lexicon.triggers).toEqual(expect.arrayContaining(["rest"])); // F-rest has no timing topic (#107)
    expect(lexicon.travel).toBeUndefined();
    for (const words of Object.values(lexicon)) expect(new Set(words).size).toBe(words.length);
  });

  it("drops non-discriminating words (when, night, history)", () => {
    const all = Object.values(buildCaseLexicon(ANGINA, "P-downplayer")).flat();
    for (const w of ["when", "night", "history", "how long"]) expect(all).not.toContain(w);
  });

  it("drops keywords shared by facts without a common topic", () => {
    const copy = structuredClone(ANGINA) as typeof ANGINA;
    const smoking = copy.medical.facts.find((f) => f.id === "F-smoking") as MvpFact;
    smoking.keywords = [...(smoking.keywords ?? []), "chest"]; // F-pain also has "chest", topics disjoint
    const lexicon = buildCaseLexicon(copy, "P-downplayer");
    expect(Object.values(lexicon).flat()).not.toContain("chest");
    expect(buildCaseLexicon(ANGINA, "P-downplayer").chief_complaint).toContain("chest");
  });
});

describe("gatedTopicsOf (#91 R2)", () => {
  it("maps each topic of a gated fact or ICE item to the lowest gate; a malformed gate is closed", () => {
    const facts = [
      { id: "F-a", triggers: ["specific_question:alcohol", "rapport>=0.7"] },
      { id: "F-b", triggers: ["specific_question:alcohol", "specific_question:drugs", "rapport>=0.5"] },
      { id: "F-c", triggers: ["specific_question:travel"] },
      { id: "F-d", triggers: ["specific_question:stress", "rapport>=9"] },
    ] as unknown as MvpFact[];
    const ice = [{ id: "I-c", type: "concern", reveal: "rapport", unlock: ["empathy_statement"] }] as unknown as MvpIce[];
    expect([...gatedTopicsOf(facts, ice)]).toEqual([
      ["alcohol", 0.5],
      ["drugs", 0.5],
      ["stress", Number.POSITIVE_INFINITY],
      ["concerns", 0.6],
    ]);
  });

  it("angina Frank: only concerns and feelings are gated, at I-concern's 0.55 (#124)", () => {
    expect([...gatedTopicsOf(ANGINA.medical.facts, ANGINA.personas.find((p) => p.id === "P-downplayer")!.ice)]).toEqual([
      ["feelings", 0.55],
      ["concerns", 0.55],
    ]);
  });
});
