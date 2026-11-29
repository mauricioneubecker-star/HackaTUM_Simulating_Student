/**
 * #193 (D-CM82): the persona calibration tool. A free text-runner session (rules Director, template speaker) is
 * replayed: the rapport curve matches the log exactly and the rebuilt gateRapport follows the RuleAnalyzer; `--set`
 * overrides move gates without touching other personas; the synthetic students meet the D-CM82 targets with the
 * case values on main.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createAffectModel } from "../packages/engine/src/affect/affectModel.js";
import { FileCaseRepository } from "../packages/engine/src/cases/repository.js";
import { effectiveFacts } from "../packages/engine/src/director/caseView.js";
import { findRepoRoot } from "../packages/engine/src/engine/config.js";
import { createEngineFactory } from "../packages/engine/src/engine/factory.js";
import { replay, type EvalScript } from "../packages/engine/src/eval/replay.js";
import { FakeLlmClient } from "../packages/engine/src/llm/fake.js";
import { personaFactory } from "../packages/engine/src/persona/index.js";
import {
  applySet,
  calRow,
  checkTargets,
  DEMO_PERSONAS,
  expandGrid,
  gateCurve,
  gatedItems,
  parseJsonl,
  presetsWith,
  STUDENT_TYPES,
  syntheticTurns,
  turnsFromLog,
} from "./persona-calibration.js";

const LINES = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "That sounds like a lot to carry on your own.",
  "And how much alcohol do you drink in a typical week?",
  "It's okay to be honest with me, I'm not here to judge.",
  "Any heart problems in your family?",
];

/**
 * @returns Logged lines of a free text-runner session with Frank.
 */
async function frankSession(): Promise<ReturnType<typeof parseJsonl>> {
  const repo = new FileCaseRepository(join(findRepoRoot(), "cases"));
  const caseFile = (await repo.get("angina-stable-001"))!;
  const script: EvalScript = { id: "t", description: "", caseId: "angina-stable-001", personas: ["P-downplayer"], kind: "long", turns: LINES };
  const lines = await replay(script, createEngineFactory(), {
    caseFile,
    personaId: "P-downplayer" as PersonaId,
    llm: new FakeLlmClient(() => "{}"),
    config: { speaker: "template", speakerModel: "none", llmMode: "fake" },
  });
  return parseJsonl(lines.map((l) => JSON.stringify(l)).join("\n"));
}

describe("persona-calibration (#193)", () => {
  it("replays a logged session exactly (fidelity 0) and rebuilds gateRapport from the rule-detected warm turns", async () => {
    const lines = await frankSession();
    const caseFile = loadRepoCase("angina-stable-001");
    const turns = turnsFromLog(lines);
    expect(turns).toHaveLength(LINES.length);
    expect(turns.map((t) => t.ruleWarm)).toEqual([false, true, false, true, false]);
    const row = calRow("log", caseFile, "P-downplayer", turns, undefined, lines);
    expect(row.fidelity).toBe(0);
    const curve = gateCurve(caseFile, "P-downplayer", turns);
    expect(curve.map((p) => p.gateRapport)).toEqual([0.35, 0.35, 0.45, 0.45, 0.55, 0.55]);
    expect(curve.every((p) => p.gate === Math.min(p.rapport, p.gateRapport))).toBe(true);
    expect(row.opens["I-concern"]).toBe(null); // two warm turns: gateRapport 0.55, but rapport is below 0.55
  });

  it("gatedItems lists release gates, lie gates and ICE gates with persona overrides applied", () => {
    const t2dm = loadRepoCase("t2dm-newonset-001");
    const tom = gatedItems(t2dm, "P-impatient").map((i) => `${i.id}:${i.kind}`);
    expect(tom).toEqual(["F-wound:fact", "F-diet:lie", "I-concern:ice"]);
    const sabine = gatedItems(t2dm, "P-distrustful").map((i) => `${i.id}:${i.kind}`);
    expect(sabine).toContain("F-family:fact");
    expect(sabine).not.toContain("F-diet:lie"); // her lie is caught by empathy, not by a rapport gate
  });

  it("applySet writes persona-level overrides only (rapportStart, ICE unlock, fact triggers, lie caughtWhen)", () => {
    const c = structuredClone(loadRepoCase("t2dm-newonset-001"));
    applySet(c, "P-impatient.rapportStart", 0.5);
    applySet(c, "P-impatient.I-concern", 0.65);
    applySet(c, "P-impatient.F-wound", 0.7);
    applySet(c, "P-impatient.F-diet", 0.8);
    const gates = Object.fromEntries(gatedItems(c, "P-impatient").map((i) => [`${i.id}:${i.kind}`, i.gate]));
    expect(gates).toEqual({ "F-wound:fact": 0.7, "F-diet:lie": 0.8, "I-concern:ice": 0.65 });
    expect(personaFactory.build(c, "P-impatient" as PersonaId).baselineRapport).toBe(0.5);
    const sabineWound = effectiveFacts(c, "P-distrustful" as PersonaId).find((f) => f.id === "F-wound")!;
    expect(sabineWound.triggers).toContain("rapport>=0.6"); // the other persona keeps the case value
    expect(() => applySet(c, "P-none.rapportStart", 0.5)).toThrow(/persona/);
    expect(() => applySet(c, "P-impatient.F-nothing", 0.5)).toThrow(/no ICE item or fact/);
  });

  it("presetsWith overrides a style preset; the empathy gain reaches the affect model", () => {
    const presets = presetsWith([["distrustful.empathyRapportGain", 1]]);
    const caseFile = loadRepoCase("t2dm-newonset-001");
    const turns = syntheticTurns("E", 0, 1);
    const base = gateCurve(caseFile, "P-distrustful", turns);
    const more = gateCurve(caseFile, "P-distrustful", turns, presets);
    expect(more[1]!.rapport - base[1]!.rapport).toBeCloseTo(0.08 * 0.4, 5);
    expect(() => presetsWith([["nostyle.x", 1]])).toThrow(/style/);
    // seam default: the engine's model is unchanged
    const profile = personaFactory.build(caseFile, "P-distrustful" as PersonaId);
    const snap = { rapport: 0.3, affect: { ...profile.baselineAffect } };
    const a = { topics: [], acts: ["empathy_statement"], source: "rules", ms: 0 } as never;
    expect(createAffectModel(profile).onStudentTurn(snap, a, { turn: 1, studentInterrupted: false }).rapport).toBeCloseTo(0.3 + 0.048, 5);
  });

  it("expandGrid builds the Cartesian product; bad grids throw", () => {
    expect(expandGrid([])).toEqual([[]]);
    const g = expandGrid(["a.x=0.1:0.3:0.1", "b.y=1:2:1"]);
    expect(g).toHaveLength(6);
    expect(g[0]).toEqual([["a.x", 0.1], ["b.y", 1]]);
    expect(() => expandGrid(["a=1:2:0"])).toThrow(/grid/);
  });

  it("the calibrated demo personas meet the D-CM82 targets for the synthetic students (regression for #193)", () => {
    for (const p of DEMO_PERSONAS) {
      const c = loadRepoCase(p.caseId as never);
      const rows = Object.fromEntries(Object.entries(STUDENT_TYPES).map(([t, pat]) => [t, calRow(t, c, p.personaId, syntheticTurns(pat, 0.04, 16))]));
      expect(checkTargets(rows), p.name).toEqual([]);
    }
  });

  it("checkTargets flags an average student who opens every gate, and a rushed one who opens any", () => {
    const row = (opens: Record<string, number | null>) => ({ source: "", personaId: "", rapportStart: 0, turns: 16, opens, gates: {}, finalGate: 0 });
    const fails = checkTargets({
      empathic: row({ a: 3, b: 4 }),
      average: row({ a: 9, b: 13 }),
      rushed: row({ a: 12, b: null }),
    });
    expect(fails).toEqual(["empathic: all open before t6", "average: every gate opens", "rushed: a gate opens"]);
  });
});
