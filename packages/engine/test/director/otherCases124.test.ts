/**
 * #124 (proposals 7 and 12) for the t2dm and pneumonia cases: reachable ICE-concern rapport gates, the deliberate
 * hard F-diet lie gate left alone, single-sentence lays and no duplicated opener content.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { MvpCaseFile } from "@vip/shared";
import { rapportGateOf } from "../../src/director/caseView.js";
import { loadCase } from "./policyFixtures.js";

let T2DM: MvpCaseFile;
let PNEU: MvpCaseFile;
beforeAll(async () => {
  T2DM = await loadCase("t2dm-newonset-001");
  PNEU = await loadCase("pneumonia-cap-001");
});

const persona = (c: MvpCaseFile, id: string) => {
  const p = c.personas.find((x) => x.id === id);
  if (!p) throw new Error(`persona ${id} missing`);
  return p;
};
const fact = (c: MvpCaseFile, id: string) => {
  const f = c.medical.facts.find((x) => x.id === id);
  if (!f) throw new Error(`fact ${id} missing`);
  return f;
};

// #193 (D-CM82) calibration: Walter's concern now needs 3 warm turns (0.6 from 0.3; was 0.5, 2 turns), so an average
// student with ~2 rule-detected warm turns no longer gets it; Sabine starts at 0.3 (was 0.25). See docs/calibration/.
describe("#124 p7 — ICE-concern rapport gates within ~2 warm turns of rapportStart (3 for Walter since #193)", () => {
  it.each([
    [() => PNEU, "P-withdrawn", 0.6, 0.3],
    [() => T2DM, "P-distrustful", 0.45, 0.2],
  ] as [() => MvpCaseFile, string, number, number][])("%s I-concern gate", (c, pid, gate, margin) => {
    const p = persona(c(), pid);
    const concern = p.ice.find((i) => i.id === "I-concern");
    expect(rapportGateOf(concern?.unlock)).toBe(gate);
    expect(gate - p.personality.behaviour.rapportStart).toBeLessThanOrEqual(margin + 1e-9);
  });
  it("Sabine's F-family override follows (0.45) and Tom's F-diet lie gate stays 0.7", () => {
    expect(rapportGateOf(persona(T2DM, "P-distrustful").factOverrides?.["F-family"]?.triggers)).toBe(0.45);
    expect(rapportGateOf((fact(T2DM, "F-diet").untruth as { caughtWhen?: string[] } | undefined)?.caughtWhen)).toBe(0.7);
  });
});

describe("#124 p12 — lays and openers", () => {
  it("t2dm openers no longer repeat the spontaneous F-fatigue (tiredness is said once)", () => {
    expect(fact(T2DM, "F-fatigue").reveal).toBe("spontaneous");
    for (const id of ["P-impatient", "P-distrustful"]) expect(persona(T2DM, id).opener).not.toMatch(/tired/i);
  });
  it.each([
    [() => T2DM, "F-fatigue"], [() => T2DM, "F-thirst"], [() => T2DM, "F-urine"], [() => T2DM, "F-vision"],
    [() => PNEU, "F-onset"], [() => PNEU, "F-confusion"],
  ] as [() => MvpCaseFile, string][])("%s lay is one sentence without a leading conjunction or No", (c, id) => {
    const lay = fact(c(), id).lay;
    expect(lay.match(/[.!?](\s|$)/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(lay).not.toMatch(/^(And|No|But)\b/);
  });
  it("pneumonia habits carry no stage-direction cough and say 'go home' only via ICE/exit line", () => {
    const chatty = persona(PNEU, "P-chatty").personality.rules.do.join(" | ");
    expect(chatty).not.toContain("cough between sentences");
    expect(chatty).toContain("mention your cough when it interrupts you");
    expect(persona(PNEU, "P-withdrawn").personality.rules.do.join(" | ")).not.toMatch(/go home/);
  });
  it("t2dm replay phrase bank openers do not repeat the F-fatigue tiredness (p12)", () => {
    const bank = JSON.parse(readFileSync(new URL("../../../../cases/phrases/t2dm-newonset-001.phrases.json", import.meta.url), "utf8"));
    const openers: string[] = JSON.stringify(bank).includes("openers") ? collectOpeners(bank) : [];
    expect(openers.length).toBeGreaterThan(0);
    for (const o of openers) expect(o).not.toMatch(/tired/i);
  });
});

/**
 * Collects every string under any "opener" key of a phrase bank, however nested.
 * @param node parsed JSON node
 * @returns all opener strings found
 */
function collectOpeners(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(collectOpeners);
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) =>
      k === "openers" && Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : collectOpeners(v));
  }
  return [];
}
