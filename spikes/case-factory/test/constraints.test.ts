/** Tests for constraints and explain (#128 part C), including edge ages. */
import { describe, expect, it } from "vitest";
import { evaluateConstraints, isRejected } from "../src/constraints/constraints.js";
import { explain } from "../src/constraints/explain.js";
import type { ConstraintRow, DiseaseModule } from "../src/constraints/types.js";

const angina: DiseaseModule = { id: "angina", label: "angina", minAge: 40, maxAge: 90, sex: ["male", "female"], ageWeights: [{ min: 55, max: 75, weight: 2, mechanism: "age-related prevalence" }] };
const row = (o: Partial<ConstraintRow> = {}): ConstraintRow => ({ index: 412, age: 58, sex: "male", householdType: "Paare mit Kind(ern)", ...o });
const failed = (r: ReturnType<typeof evaluateConstraints>, id: string): boolean => r.some((x) => x.id === id && !x.ok);

describe("age and sex", () => {
  it("rejects a 23-year-old and explains it", () => {
    const e = explain(angina, row({ age: 23, sex: "female" }));
    expect(e.accepted).toBe(false);
    expect(e.lines[0]).toBe("row 412: 23-year-old woman, angina module min age 40, person is 23 (hard) → rejected");
  });
  it("edge ages: 39 rejected, 40 accepted, 90 accepted, 91 rejected", () => {
    expect(isRejected(evaluateConstraints(angina, row({ age: 39 })))).toBe(true);
    expect(isRejected(evaluateConstraints(angina, row({ age: 40 })))).toBe(false);
    expect(isRejected(evaluateConstraints(angina, row({ age: 90 })))).toBe(false);
    expect(isRejected(evaluateConstraints(angina, row({ age: 91 })))).toBe(true);
  });
  it("sex restriction", () => {
    expect(isRejected(evaluateConstraints({ ...angina, sex: ["female"] }, row()))).toBe(true);
  });
  it("weights never reject and report the multiplier", () => {
    const r = evaluateConstraints(angina, row({ age: 60 }));
    expect(r.find((x) => x.level === "weight")?.weight).toBe(2);
    expect(isRejected(evaluateConstraints(angina, row({ age: 45 })))).toBe(false);
  });
});

describe("timeline", () => {
  it("smoking start age beyond current age is rejected; pack-years bound", () => {
    expect(failed(evaluateConstraints(angina, row({ age: 45 }), { smoking: { startAge: 50, packsPerDay: 1 } }), "timeline.smoking.start")).toBe(true);
    expect(failed(evaluateConstraints(angina, row({ age: 45 }), { smoking: { startAge: 20, packsPerDay: 1, packYears: 25 } }), "timeline.smoking.packyears")).toBe(false);
    expect(failed(evaluateConstraints(angina, row({ age: 45 }), { smoking: { startAge: 20, packsPerDay: 1, packYears: 26 } }), "timeline.smoking.packyears")).toBe(true);
    expect(failed(evaluateConstraints(angina, row({ age: 45 }), { smoking: { startAge: 9, packsPerDay: 1 } }), "timeline.smoking.start")).toBe(true);
  });
  it("job tenure vs age (edge: 14 start)", () => {
    expect(failed(evaluateConstraints(angina, row({ age: 50 }), { yearsInCurrentJob: 36 }), "timeline.job")).toBe(false);
    expect(failed(evaluateConstraints(angina, row({ age: 50 }), { yearsInCurrentJob: 37 }), "timeline.job")).toBe(true);
  });
  it("children's ages vs parent age: hard, unusual warns", () => {
    const hard = evaluateConstraints(angina, row({ age: 45 }), { children: [{ age: 40 }] });
    expect(failed(hard, "timeline.child.0")).toBe(true);
    const warn = evaluateConstraints(angina, row({ age: 45 }), { children: [{ age: 28 }] });
    expect(failed(warn, "timeline.child.0")).toBe(false);
    expect(failed(warn, "timeline.child.0.unusual")).toBe(true);
    expect(isRejected(warn)).toBe(false);
    expect(failed(evaluateConstraints(angina, row({ age: 70, sex: "female" }), { children: [{ age: 17 }] }), "timeline.child.0")).toBe(true);
  });
});

describe("pregnancy and contraindications", () => {
  it("men and out-of-window ages cannot be pregnant", () => {
    expect(failed(evaluateConstraints(angina, row(), { pregnant: true }), "pregnancy.feasible")).toBe(true);
    expect(failed(evaluateConstraints(angina, row({ sex: "female", age: 53 }), { pregnant: true }), "pregnancy.feasible")).toBe(true);
    expect(failed(evaluateConstraints(angina, row({ sex: "female", age: 52 }), { pregnant: true }), "pregnancy.feasible")).toBe(false);
  });
  it("module contraindicated in pregnancy rejects; tag hook rejects", () => {
    expect(isRejected(evaluateConstraints({ ...angina, pregnancyContraindicated: true }, row({ sex: "female", age: 42 }), { pregnant: true }))).toBe(true);
    expect(isRejected(evaluateConstraints({ ...angina, contraindicatedTags: ["x"] }, row(), { tags: ["x"] }))).toBe(true);
    expect(isRejected(evaluateConstraints({ ...angina, contraindicatedTags: ["x"] }, row(), { tags: [] }))).toBe(false);
  });
});

describe("household consistency", () => {
  it("single parent who sees son at weekends is rejected", () => {
    const r = evaluateConstraints(angina, row({ householdType: "Alleinerziehende Elternteile" }), { claims: ["sees-child-at-weekends"] });
    expect(failed(r, "household.sees-child-at-weekends")).toBe(true);
  });
  it("lives alone vs partner/child at home; consistent cases pass", () => {
    const alone = row({ householdType: "Einpersonenhaushalte (Singlehaushalte)" });
    expect(isRejected(evaluateConstraints(angina, alone, { claims: ["lives-with-partner"] }))).toBe(true);
    expect(isRejected(evaluateConstraints(angina, alone, { claims: ["child-at-home"] }))).toBe(true);
    expect(isRejected(evaluateConstraints(angina, alone, { claims: ["sees-child-at-weekends"] }))).toBe(false);
  });
});

describe("explain", () => {
  it("lists every constraint and a final verdict line", () => {
    const e = explain(angina, row({ age: 58 }), { yearsInCurrentJob: 10 });
    expect(e.accepted).toBe(true);
    expect(e.lines.at(-1)).toBe("row 412: 58-year-old man: angina → accepted");
    expect(e.lines.length).toBe(e.results.length + 1);
  });
});
