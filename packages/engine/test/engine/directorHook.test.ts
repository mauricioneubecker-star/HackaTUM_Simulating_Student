/**
 * #218 (T-CM114 checkpoint 1): `runDirector`'s `onRulePlan` hook. While the brain is deciding, the hook gets the rule
 * Director's plan for the turn, which is exactly the plan a brain fallback makes; it is not called on the rules path
 * or once the brain has settled, and a throwing hook never changes the Director's result.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, LlmDirector, PersonaId, SessionState, TurnAnalyzer } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { buildCaseLexicon, effectiveFacts, getPersona } from "../../src/director/caseView.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { runDirector, type DirectorParts, type DirectorResult, type DirectorTurn } from "../../src/engine/director.js";
import { createSessionState } from "../../src/engine/session.js";

const CASE = loadRepoCase("angina-stable-001");
const PERSONA = "P-worrier" as PersonaId;
const DECISION: BrainDecision = {
  analysis: { topics: [{ topic: "smoking", evidence: "smoke" }], acts: ["closed_question"] },
  releases: [],
  iceReleases: [],
  deflections: [],
  reason: "test",
};

/**
 * Director parts with the real rule parts and an optional brain.
 * @param brain The brain's `decide`, or undefined for the rules path.
 * @param analyzer Optional analyzer override.
 * @returns Parts.
 */
function parts(brain?: LlmDirector["decide"], analyzer?: TurnAnalyzer): DirectorParts {
  const deps = defaultDeps();
  const profile = deps.personaFactory.build(CASE, PERSONA);
  return {
    analyzer: analyzer ?? deps.analyzer(CASE, { speakerModel: "none" }, { stream: async function* () {} }),
    policy: deps.policy(CASE, PERSONA, profile),
    affect: deps.affectModel(profile),
    flagger: deps.flagger!,
    ...(brain ? { brain: { director: { decide: brain }, guard: deps.brainGuard(CASE, PERSONA, profile, {}), timeoutMs: 200 } } : {}),
    now: () => performance.now(),
  };
}

/**
 * Turn 1 of a fresh session.
 * @param utterance Student text.
 * @returns The Director's view of the turn.
 */
function turn(utterance: string): DirectorTurn {
  const deps = defaultDeps();
  const profile = deps.personaFactory.build(CASE, PERSONA);
  const state: SessionState = createSessionState({
    sessionId: "h",
    caseId: CASE.caseId,
    persona: getPersona(CASE, PERSONA),
    facts: effectiveFacts(CASE, PERSONA),
    profile,
  });
  state.turn = 1;
  state.history.push({ role: "student", text: utterance, turn: 1 });
  return {
    state,
    utterance,
    analyzerContext: { previousTopics: [], caseLexicon: buildCaseLexicon(CASE, PERSONA), pertinentNegatives: CASE.medical.pertinentNegatives },
    caseFile: CASE,
    personaId: PERSONA,
    studentInterrupted: false,
    historyTurns: 40,
    t0: performance.now(),
  };
}

/**
 * A brain that rejects after a delay (so the Director falls back).
 * @param ms Delay.
 * @returns `decide`.
 */
function failingAfter(ms: number): LlmDirector["decide"] {
  return () => new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("x"), { code: "schema" })), ms));
}

describe("runDirector onRulePlan hook (#218)", () => {
  it("is called once while the brain decides, with exactly the plan the fallback then makes", async () => {
    const seen: DirectorResult[] = [];
    const result = await runDirector(parts(failingAfter(30)), turn("Do you smoke?"), { onRulePlan: (r) => seen.push(r) });
    expect(seen).toHaveLength(1);
    expect(result.director).toEqual({ source: "fallback" });
    expect(seen[0]!.plan).toEqual(result.plan);
    expect(seen[0]!.gateRapport).toEqual(result.gateRapport);
    expect(seen[0]!.direction).toBeUndefined();
    expect(seen[0]!.events).not.toContain("brain_fallback");
    expect(seen[0]!.plan.releases.map((r) => r.id)).toContain("F-smoking");
  });

  it("is never called on the rules path", async () => {
    const seen: DirectorResult[] = [];
    await runDirector(parts(), turn("Do you smoke?"), { onRulePlan: (r) => seen.push(r) });
    expect(seen).toEqual([]);
  });

  it("is not called when the brain settled before the rule analysis", async () => {
    const seen: DirectorResult[] = [];
    const base = defaultDeps().analyzer(CASE, { speakerModel: "none" }, { stream: async function* () {} });
    const slowAnalyzer: TurnAnalyzer = {
      analyze: (u, c, s) => new Promise((resolve) => setTimeout(() => resolve(base.analyze(u, c, s)), 20)),
    };
    const result = await runDirector(parts(async () => DECISION, slowAnalyzer), turn("Do you smoke?"), { onRulePlan: (r) => seen.push(r) });
    await new Promise((r) => setTimeout(r, 30));
    expect(result.director?.source).toBe("llm");
    expect(seen).toEqual([]);
  });

  it("a throwing hook does not change the Director's result", async () => {
    const plain = await runDirector(parts(failingAfter(20)), turn("Do you smoke?"));
    const hooked = await runDirector(parts(failingAfter(20)), turn("Do you smoke?"), {
      onRulePlan: () => {
        throw new Error("hook bug");
      },
    });
    const noMs = (r: DirectorResult): unknown => ({ ...r.plan, analysis: { ...r.plan.analysis, ms: 0 } });
    expect(noMs(hooked)).toEqual(noMs(plain));
    expect(hooked.events).toEqual(plain.events);
  });

  /** #218 cold review: the order matcher's second reading (utterance without the order words) is shared, not repeated. */
  it("the analyzer reads an order utterance once per reading, shared by the hook and the fallback", async () => {
    const base = defaultDeps().analyzer(CASE, { speakerModel: "none" }, { stream: async function* () {} });
    const calls: string[] = [];
    const counting: TurnAnalyzer = { analyze: (u, c, s) => (calls.push(u), base.analyze(u, c, s)) };
    const seen: DirectorResult[] = [];
    const utterance = "Does your chest hurt? Let's do an ECG.";
    const result = await runDirector(parts(failingAfter(30), counting), turn(utterance), { onRulePlan: (r) => seen.push(r) });
    expect(seen).toHaveLength(1);
    expect(result.plan.orders).toEqual([{ method: "ecg" }]);
    expect(seen[0]!.plan).toEqual(result.plan);
    expect(calls).toHaveLength(2); // the whole utterance, then once without the order words
    expect(calls[0]).toBe(utterance);
    const plainCalls: string[] = [];
    const plain: TurnAnalyzer = { analyze: (u, c, s) => (plainCalls.push(u), base.analyze(u, c, s)) };
    await runDirector(parts(failingAfter(30), plain), turn(utterance));
    expect(plainCalls).toEqual(calls); // the same readings as without the hook
  });
});
