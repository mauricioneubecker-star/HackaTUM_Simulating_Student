/** Tests for constraints and explain (#128 part C), run through `evaluateModule` with the SHIPPED angina module (edge ages included). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isRejected } from "../src/constraints/constraints.js";
import { explain } from "../src/constraints/explain.js";
import { evaluateModule } from "../src/constraints/module.js";
import type { ConstraintRow, PersonaFacts } from "../src/constraints/types.js";
import { DiseaseModule } from "../src/disease/schema.js";

const angina = DiseaseModule.parse(JSON.parse(readFileSync(join(import.meta.dirname, "..", "registry", "diseases", "angina-stable.module.json"), "utf8")));
const row = (o: Partial<ConstraintRow> = {}): ConstraintRow => ({ index: 412, age: 58, sex: "male", householdType: "Paare mit Kind(ern)", maritalStatus: "Verheiratet", ...o });
const evaluateConstraints = (_m: unknown, r: ConstraintRow, f: PersonaFacts = {}) => evaluateModule(angina, r, f);
const failed = (r: ReturnType<typeof evaluateConstraints>, id: string): boolean => r.some((x) => x.id === id && !x.ok);
const weightOf = (r: ReturnType<typeof evaluateConstraints>): number[] => r.filter((x) => x.level === "weight").map((x) => x.weight ?? 1);

describe("age and sex (shipped module)", () => {
  it("rejects a minor through the module's hard adult minimum and explains it", () => {
    const e = explain(angina, row({ age: 17, sex: "female" }));
    expect(e.accepted).toBe(false);
    expect(e.lines[0]).toMatch(/^row 412: 17-year-old woman, .*person is 17 \(hard\) → rejected$/);
  });
  it("edge ages: 17 rejected, 18 accepted, 120 accepted", () => {
    expect(isRejected(evaluateModule(angina, row({ age: 17 })))).toBe(true);
    expect(isRejected(evaluateModule(angina, row({ age: 18 })))).toBe(false);
    expect(isRejected(evaluateModule(angina, row({ age: 120 })))).toBe(false);
  });
  it("sex-specific bands of the module: weights at the thresholds, warning below for men, never a rejection", () => {
    expect(weightOf(evaluateModule(angina, row({ age: 54 })))).toEqual([]);
    expect(weightOf(evaluateModule(angina, row({ age: 55 })))).toEqual([2]);
    expect(weightOf(evaluateModule(angina, row({ age: 64, sex: "female" })))).toEqual([0.5]);
    expect(weightOf(evaluateModule(angina, row({ age: 65, sex: "female" })))).toEqual([2]);
    const young = evaluateModule(angina, row({ age: 30 }));
    expect(young.some((r) => r.level === "warn" && !r.ok)).toBe(true);
    expect(isRejected(young)).toBe(false);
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

describe("household and timeline additions", () => {
  it("a child at home contradicts a childless couple household and a single-person household", () => {
    const couple = row({ householdType: "Paare ohne Kind(er)" });
    expect(failed(evaluateConstraints(angina, couple, { claims: ["child-at-home"] }), "household.child-at-home")).toBe(true);
    expect(isRejected(evaluateConstraints(angina, row({ householdType: "Paare mit Kind(ern)" }), { claims: ["child-at-home"] }))).toBe(false);
    expect(isRejected(evaluateConstraints(angina, couple, { claims: ["sees-child-at-weekends", "lives-with-partner"] }))).toBe(false);
  });
  it("no partner at home contradicts a couple household", () => {
    expect(failed(evaluateConstraints(angina, row({ householdType: "Paare ohne Kind(er)" }), { claims: ["no-partner-at-home"] }), "household.no-partner-at-home")).toBe(true);
    expect(isRejected(evaluateConstraints(angina, row({ householdType: "Einpersonenhaushalte (Singlehaushalte)" }), { claims: ["no-partner-at-home"] }))).toBe(false);
  });
  it("living with a partner is a warning, not a rejection, for a widowed person (marital status check)", () => {
    const r = evaluateConstraints(angina, row({ householdType: "Paare ohne Kind(er)", maritalStatus: "Verwitwet" }), { claims: ["lives-with-partner"] });
    expect(failed(r, "household.lives-with-partner.marital")).toBe(true);
    expect(isRejected(r)).toBe(false);
    expect(failed(evaluateConstraints(angina, row({ householdType: "Paare ohne Kind(er)" }), { claims: ["lives-with-partner"] }), "household.lives-with-partner.marital")).toBe(false);
  });
  it("hypertension onset must be an adult onset", () => {
    expect(failed(evaluateConstraints(angina, row({ age: 22 }), { hypertension: { yearsAgo: 5 } }), "timeline.hypertension")).toBe(true);
    expect(failed(evaluateConstraints(angina, row({ age: 23 }), { hypertension: { yearsAgo: 5 } }), "timeline.hypertension")).toBe(false);
  });
});

describe("explain", () => {
  it("lists every constraint and a final verdict line", () => {
    const e = explain(angina, row({ age: 58 }), { yearsInCurrentJob: 10 });
    expect(e.accepted).toBe(true);
    expect(e.lines.at(-1)).toBe(`row 412: 58-year-old man: ${angina.label} → accepted`);
    expect(e.lines.length).toBe(e.results.length + 1);
  });
});

describe("module constraint wording (#207)", () => {
  it("an age-zero ceiling reads 'of any age', not 'aged 0 and under'", async () => {
    const { moduleConstraintResults } = await import("../src/constraints/module.js");
    const m = { label: "m", constraints: [{ id: "C-x", sex: "male", ageMax: 0, strength: "hard", reason: "r" }] } as never;
    const r = moduleConstraintResults(m, { index: 0, age: 58, sex: "male" });
    expect(r[0]!.reason).toContain("men of any age");
    expect(r[0]!.reason).not.toContain("and under");
  });
});
