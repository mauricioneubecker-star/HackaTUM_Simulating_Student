/**
 * Review helpers of the case factory (#161, #163): ICE gate mapping and lint, difficulty tags, flatness lints, the
 * objective trace and the batch diversity report. Free: committed case files and the sampler only, no LLM.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile } from "@vip/shared";
import { gateTriggers } from "../src/binding/draft.js";
import { ICE_GATE_MAX, RAPPORT_GATES, iceRapportGate } from "../src/binding/schema.js";
import { defaultLints, flatnessCaseLint, iceGateCaseLint } from "../src/lints.js";
import { loadRows } from "../src/persona/sample.js";
import { difficultyOf, isGatedFact } from "../src/review/difficulty.js";
import { ageBand, batchReport, caseRows, loadGeneratedCases, renderBatchReport, renderSampleReport, repeated, sampleReport, tvd } from "../src/review/report.js";
import { traceObjectives } from "../src/review/trace.js";
import { parseReportArgs, runReport } from "../src/cli.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const CASES = join(ROOT, "cases");
const GENERATED = join(CASES, "generated");
const load = (path: string): MvpCaseFile => JSON.parse(readFileSync(path, "utf8")) as MvpCaseFile;
const handWritten = readdirSync(CASES).filter((f) => f.endsWith(".case.json")).map((f) => load(join(CASES, f)));
const angina = load(join(CASES, "angina-stable-001.case.json"));
const r0 = load(join(GENERATED, "gen-angina-stable-r0-s7.case.json"));
/** Row 2 seed 7: open and honest under behaviour-map@2 (#163). */
const r2 = load(join(GENERATED, "gen-angina-stable-r2-s7.case.json"));
/** Row 2 seed 1: the lying generated patient (stoic, minimising, lies about smoking; #163, D-CM74). */
const r2Lie = load(join(GENERATED, "gen-angina-stable-r2-s1.case.json"));

/**
 * A copy of a case with one persona patched.
 * @param c Case.
 * @param patch Fields merged into persona 0 (behaviour and ice replace).
 * @returns The patched copy.
 */
function withPersona(c: MvpCaseFile, patch: Record<string, unknown>): MvpCaseFile {
  const copy = structuredClone(c);
  Object.assign(copy.personas[0]!, patch);
  return copy;
}

describe("ICE gates relative to rapportStart (#163)", () => {
  it("maps low/medium/high to start + 0.1/0.2/0.3, capped at 0.95, always above the start (#163)", () => {
    expect(iceRapportGate("none", 0.3)).toBeUndefined();
    expect(iceRapportGate("low", 0.3)).toBe(0.4);
    expect(iceRapportGate("medium", 0.61)).toBe(0.81);
    expect(iceRapportGate("high", 0.5)).toBe(0.8);
    expect(iceRapportGate("high", 0.9)).toBe(ICE_GATE_MAX);
    expect(iceRapportGate("low", 0.95)).toBeUndefined();
    for (let s = 0.1; s <= 0.9; s += 0.01) for (const g of ["low", "medium", "high"] as const) {
      const t = iceRapportGate(g, Math.round(s * 100) / 100);
      if (t !== undefined) expect(t).toBeGreaterThan(Math.round(s * 100) / 100);
    }
  });
  it("row 0 seed 7 (start 0.61): the old absolute low and medium gates were always open, the new ones are not (#163)", () => {
    expect(RAPPORT_GATES.low).toBeLessThan(0.61);
    expect(RAPPORT_GATES.medium).toBeLessThan(0.61);
    expect(gateTriggers(["concerns"], "specific_question", true, "medium", 0.61)).toEqual(["specific_question:concerns", "empathy_statement", "rapport>=0.81"]);
  });
  it("the lint rejects an ICE gate at or below rapportStart; hand-written and committed generated cases pass (#163)", () => {
    const bad = withPersona(r0, { ice: [{ id: "I-concern", type: "concern", text: "x", reveal: "rapport", unlock: ["rapport>=0.55"] }] });
    expect(iceGateCaseLint(bad).map((f) => f.id)).toEqual(["L-ice-gate"]);
    for (const c of [...handWritten, r0, r2, r2Lie]) expect(iceGateCaseLint(c), c.caseId).toEqual([]);
    expect(defaultLints).toContain(iceGateCaseLint);
  });
});

describe("flatness lints (#161)", () => {
  it("are warnings only and part of the default lints (#161)", () => {
    expect(defaultLints).toContain(flatnessCaseLint);
    for (const c of [...handWritten, r0, r2, r2Lie]) for (const f of flatnessCaseLint(c)) expect(f.severity).toBe("warn");
  });
  it("flag the committed generated cases: r2 seed 7 (open, honest, rapport 0.63) over-cooperative; r0 and the lying r2 seed 1 clean (#161, #163)", () => {
    expect(flatnessCaseLint(r0).map((f) => f.id)).toEqual([]);
    expect(flatnessCaseLint(r2).map((f) => f.id)).toEqual(["L-overcooperative"]);
    expect(flatnessCaseLint(r2Lie).map((f) => f.id)).toEqual([]);
  });
  it("flag a patient with no gated fact (#161)", () => {
    const flat = structuredClone(r0);
    flat.medical.facts = flat.medical.facts.map((f) => ({ ...f, reveal: "specific_question" as const, triggers: [], untruth: undefined }));
    flat.personas[0]!.factOverrides = {};
    expect(flatnessCaseLint(flat).map((f) => f.id)).toContain("L-flat-gates");
    expect(flatnessCaseLint(r0).map((f) => f.id)).not.toContain("L-flat-gates");
  });
  it("leave a guarded, lying, low-rapport patient alone (#161)", () => {
    const hard = withPersona(r2Lie, { personality: { ...r2Lie.personas[0]!.personality, behaviour: { style: "distrustful", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.3 } }, ice: r2Lie.personas[0]!.ice!.map((i) => ({ ...i, reveal: "specific_question" })) });
    expect(flatnessCaseLint(hard)).toEqual([]);
  });
});

describe("difficulty tags (#161)", () => {
  it("are derived from content and ordered: r0 (open, honest) easier than r2 seed 1 (lies, minimising) (#161, #163)", () => {
    const d0 = difficultyOf(r0, r0.personas[0]!);
    const d2 = difficultyOf(r2Lie, r2Lie.personas[0]!);
    expect(d0.level).toBe("easy");
    expect(d2.tags).toContain("lie");
    expect(d2.score).toBeGreaterThan(d0.score);
    expect(d0.tags).toEqual(expect.arrayContaining(["gated-facts:1", "behaviour:neutral/open", "hidden-ice:2"]));
  });
  it("a distrustful, concealing, lying patient with rapport-gated ICE is hard (#161)", () => {
    const hard = withPersona(r2Lie, {
      personality: { ...r2Lie.personas[0]!.personality, behaviour: { style: "distrustful", verbosity: "terse", disclosurePolicy: "concealing", rapportStart: 0.25 } },
      ice: r2Lie.personas[0]!.ice!.map((i) => ({ ...i, reveal: "rapport", unlock: ["rapport>=0.45"] })),
    });
    const d = difficultyOf(hard, hard.personas[0]!);
    expect(d.level).toBe("hard");
    expect(d.tags).toEqual(expect.arrayContaining(["lie", "behaviour:distrustful/concealing", "hidden-ice:3", "rapport-ice:3", "low-rapport"]));
  });
  it("counts a fact as gated for vague-first, rapport, follow-up or an untruth, not for a plain specific question (#161)", () => {
    const base = r0.medical.facts[0]!;
    expect(isGatedFact({ ...base, reveal: "specific_question", triggers: ["specific_question:pain_site"] })).toBe(false);
    expect(isGatedFact({ ...base, reveal: "vague_then_full" })).toBe(true);
    expect(isGatedFact({ ...base, reveal: "specific_question", triggers: ["rapport>=0.6"] })).toBe(true);
    expect(isGatedFact({ ...base, reveal: "specific_question", triggers: ["follow_up:smoking"] })).toBe(true);
  });
  it("covers every hand-written persona without throwing (#161)", () => {
    for (const c of handWritten) for (const p of c.personas) expect(["easy", "medium", "hard"]).toContain(difficultyOf(c, p).level);
  });
});

describe("objective -> fact -> checklist trace (#161, #140)", () => {
  it("traces the hand-written angina objectives to checklist items (#161)", () => {
    const t = traceObjectives(angina, angina.personas[0]!);
    const soc = t.objectives.find((o) => o.id === "obj-socrates")!;
    expect(soc.structured).toBe(true);
    expect(soc.facts).toContain("F-pain");
    expect(soc.checklist).toContain("F-pain");
    expect(t.objectives.every((o) => o.structured)).toBe(true);
  });
  it("marks plain-string objectives of the generated cases as not traced (#161)", () => {
    const t = traceObjectives(r0, r0.personas[0]!);
    expect(t.objectives).toHaveLength(3);
    for (const o of t.objectives) {
      expect(o.structured).toBe(false);
      expect(o.issues[0]).toMatch(/plain-string/);
    }
    expect(t.uncoveredKeyFacts).toEqual([]);
  });
  it("flags unknown evidence, evidence without a checklist item and key facts no objective names (#161)", () => {
    const c = structuredClone(angina);
    c.medical.scenario.learningObjectives = [{ id: "obj-x", text: "x", kind: "history", evidence: { facts: ["F-pain", "F-nope" as never] } }];
    const t = traceObjectives(c, c.personas[0]!);
    expect(t.objectives[0]!.issues).toContain("unknown fact F-nope");
    expect(t.uncoveredKeyFacts.length).toBeGreaterThan(0);
    expect(t.uncoveredKeyFacts).not.toContain("F-pain");
  });
});

describe("batch diversity report (#161)", () => {
  it("helpers: TVD, repeats, age bands (#161)", () => {
    expect(tvd({ a: 0.5, b: 0.5 }, { a: 0.5, b: 0.5 })).toBe(0);
    expect(tvd({ a: 1 }, { b: 1 })).toBe(1);
    expect(repeated(["x", "y", "x"])).toEqual({ x: 2 });
    expect(ageBand(58)).toBe("50-59");
  });
  it("summarises the committed generated cases (#161)", () => {
    // The first angina batch only (r0 s7, r2 s1, r2 s7; later combos #207 are excluded): other diseases' cases (#186) and local gitignored gen-var-* variants (#203) live in the same folder.
    const angina = loadGeneratedCases(GENERATED).filter((g) => /^gen-angina-stable-r(0-s7|2-s1|2-s7)$/.test(g.caseFile.caseId));
    const r = batchReport(caseRows(angina), loadRows());
    expect(r.n).toBe(3);
    expect(r.lieRate).toBe(0.333);
    expect(r.rows.map((x) => x.name)).toEqual(["Detlef Huber", "Heike Fuchs", "Angelika Schmitt"]);
    expect(r.rows.every((x) => x.behaviourMap === "behaviour-map@2")).toBe(true);
    expect(r.demographics.migrationBackground.tvd).toBe(0);
    expect(r.flatness).toEqual({ "L-overcooperative": 1 });
    const text = renderBatchReport(r, { trace: true });
    expect(text).toMatch(/Demographic mismatch/);
    expect(text).toMatch(/plain-string objective/);
  });
  it("flags repeated names in a batch (#161)", () => {
    const rows = caseRows([{ caseFile: r0 }, { caseFile: structuredClone(r0) }]);
    expect(batchReport(rows, loadRows()).repeats.full).toEqual({ "Detlef Huber": 2 });
  });
  it("the sampler-only report is free and deterministic (#161, #163)", () => {
    const a = sampleReport(loadRows(), 600, "behaviour-map@2");
    expect(a).toEqual(sampleReport(loadRows(), 600, "behaviour-map@2"));
    expect(a.distinctFullNames).toBeGreaterThan(100);
    expect(renderSampleReport(a)).toMatch(/behaviour-map@2/);
  });
  it("the CLI parses report options and runs on the committed cases (#161)", () => {
    expect(parseReportArgs(["report", "--sample", "50", "--behaviour-map", "2"])).toMatchObject({ sample: 50, behaviourMap: "behaviour-map@2", lieRule: "lie-rule@2" });
    expect(parseReportArgs(["report", "--sample", "50", "--behaviour-map", "1"])).toMatchObject({ behaviourMap: "behaviour-map@1", lieRule: "lie-rule@1" }); // paired rule (#163)
    expect(parseReportArgs(["report", "--sample", "50", "--lie-rule", "1"])).toMatchObject({ behaviourMap: "behaviour-map@2", lieRule: "lie-rule@1" });
    expect(() => parseReportArgs(["report", "--sample", "0"])).toThrow(/positive integer/);
    expect(runReport(parseReportArgs(["report"]), ROOT)).toMatch(/Batch diversity report: \d+ persona/);
    expect(JSON.parse(runReport(parseReportArgs(["report", "--sample", "30", "--json"]), ROOT)).n).toBe(30);
  });
});
