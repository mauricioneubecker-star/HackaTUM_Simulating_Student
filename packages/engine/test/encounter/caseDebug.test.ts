/** buildCaseDebug (src/encounter/caseDebug.ts, CONTRACTS §2 0.3.7, T-CM38 #67) and its Encounter emit/gate. */
import { describe, expect, it } from "vitest";
import type { EncounterOptions, LlmClient, TurnLogger, VipStateEvent } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { buildCaseDebug, createEncounter } from "../../src/index.js";

const CASE = loadRepoCase("angina-stable-001");
const NULL_LOGGER: TurnLogger = { write: () => {}, close: async () => {} };

/**
 * Encounter on the fake engine that records `vip.state` events.
 * @param over Option overrides.
 * @returns Encounter and the recorded `case_debug` events getter.
 */
function setup(over: Partial<EncounterOptions> = {}) {
  const engine = fakeEngineFactory.create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: {} as LlmClient,
    config: { speakerModel: "none" },
  });
  const enc = createEncounter({
    engine,
    caseFile: CASE,
    logger: NULL_LOGGER,
    mode: "text",
    debug: false,
    allowDebug: false,
    models: { speaker: "template" },
    ...over,
  });
  const states: VipStateEvent[] = [];
  enc.on((e) => {
    if (e.kind === "state") states.push(e.event);
  });
  return { enc, states, caseDebugs: () => states.filter((s) => s.type === "case_debug") };
}

describe("buildCaseDebug", () => {
  it("applies persona factOverrides (lay) and keeps case-file order", () => {
    const persona = CASE.personas.find((p) => Object.values(p.factOverrides ?? {}).some((o) => o?.lay))!;
    const [id, override] = Object.entries(persona.factOverrides!).find(([, o]) => o?.lay)!;
    const dbg = buildCaseDebug(CASE, persona.id);
    expect(dbg.facts.map((f) => f.id)).toEqual(CASE.medical.facts.map((f) => f.id));
    expect(dbg.facts.find((f) => f.id === id)!.lay).toBe(override!.lay);
    expect(dbg.persona.personaId).toBe(persona.id);
    expect(dbg.persona.opener).toBe(persona.opener);
    expect(dbg.doorNote).toBe(CASE.medical.scenario.doorNote);
    expect(dbg.pertinentNegatives).toEqual(CASE.medical.pertinentNegatives);
    expect(dbg.ice.map((i) => i.id)).toEqual(persona.ice.map((i) => i.id));
  });

  it("maps untruths to stated + resolve triggers", () => {
    const withLie = CASE.personas.map((p) => buildCaseDebug(CASE, p.id)).flatMap((d) => d.facts).find((f) => f.untruth);
    expect(withLie?.untruth?.stated).toBeTruthy();
    expect(withLie?.untruth?.resolveTriggers.length).toBeGreaterThan(0);
  });

  it("is deep-copy safe: mutating the result leaves the case file untouched", () => {
    const before = JSON.stringify(CASE);
    const dbg = buildCaseDebug(CASE, CASE.personas[0].id);
    dbg.facts[0]!.truth = "changed";
    dbg.facts[0]!.triggers?.push("closing");
    dbg.pertinentNegatives.push("x");
    dbg.ice[0]!.unlock?.push("closing");
    expect(JSON.stringify(CASE)).toBe(before);
    expect(buildCaseDebug(CASE, CASE.personas[0].id).facts[0]!.truth).toBe(CASE.medical.facts[0]!.truth);
  });

  it("throws for an unknown persona", () => {
    expect(() => buildCaseDebug(CASE, "P-nobody")).toThrow();
  });

  it("#140: carries the learning objectives with their linked ids (tutor view), as copies", () => {
    const dbg = buildCaseDebug(CASE, "P-downplayer");
    expect(dbg.objectives?.map((o) => o.id)).toEqual(["obj-socrates", "obj-cv-risk", "obj-adherence", "obj-ice"]);
    expect(dbg.objectives?.[0]).toMatchObject({ kind: "history", evidence: { negatives: ["no pain in jaw or neck"] } });
    expect(dbg.objectives?.[0]!.evidence.facts).toContain("F-pain");
    dbg.objectives![0]!.evidence.facts!.push("F-x");
    expect(buildCaseDebug(CASE, "P-downplayer").objectives?.[0]!.evidence.facts).not.toContain("F-x");
    const plain = { ...CASE, medical: { ...CASE.medical, scenario: { ...CASE.medical.scenario, learningObjectives: ["take a history"] } } };
    expect(buildCaseDebug(plain, "P-downplayer").objectives).toEqual([{ id: "obj-1", text: "take a history", kind: "history", evidence: {} }]);
    const none = { ...CASE, medical: { ...CASE.medical, scenario: { ...CASE.medical.scenario, learningObjectives: undefined } } };
    expect(buildCaseDebug(none, "P-downplayer").objectives).toBeUndefined();
  });
});

describe("Encounter case_debug emit", () => {
  it("is sent once right after session_started when debug is effective", async () => {
    const { enc, states, caseDebugs } = setup({ debug: true, allowDebug: true });
    await enc.open();
    expect(states[0]!.type).toBe("session_started");
    expect(states[1]!.type).toBe("case_debug");
    enc.control({ type: "set_debug", debug: true }); // already on: not sent again
    expect(caseDebugs()).toHaveLength(1);
  });

  it("is re-sent on every off -> on switch (#129: the web drops it on off)", async () => {
    const { enc, caseDebugs } = setup({ debug: true, allowDebug: true });
    await enc.open();
    enc.control({ type: "set_debug", debug: false });
    expect(caseDebugs()).toHaveLength(1);
    enc.control({ type: "set_debug", debug: true });
    expect(caseDebugs()).toHaveLength(2);
  });

  it("is never sent in student mode, even when debug is requested without allowDebug", async () => {
    const { enc, caseDebugs } = setup({ debug: true, allowDebug: false });
    await enc.open();
    enc.control({ type: "set_debug", debug: true });
    expect(caseDebugs()).toHaveLength(0);
  });

  it("#140 (D-CM56 Q2): no learning objective reaches a student-mode client (not in session_started / the door note)", async () => {
    const { enc, states } = setup({ debug: false, allowDebug: true });
    await enc.open();
    const sent = JSON.stringify(states);
    expect(sent).toContain("session_started");
    for (const o of CASE.medical.scenario.learningObjectives ?? []) {
      const text = typeof o === "string" ? o : o.text;
      expect(sent).not.toContain(text);
      expect(CASE.medical.scenario.doorNote).not.toContain(text);
    }
  });

  it("is sent on a mid-session set_debug on-switch if not sent yet", async () => {
    const { enc, caseDebugs } = setup({ debug: false, allowDebug: true });
    await enc.open();
    expect(caseDebugs()).toHaveLength(0);
    enc.control({ type: "set_debug", debug: true });
    expect(caseDebugs()).toHaveLength(1);
  });
});
