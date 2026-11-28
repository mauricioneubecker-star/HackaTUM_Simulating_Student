/** Tests for guideline excerpt selection and the age-relative exposure numbers (#128 cold-review fixes). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveExposures, loadAssembly, resolveAssembly } from "../src/assembly.js";
import { citedIds, parseExcerpts, renderExcerpts } from "../src/guidelines.js";

const spike = join(import.meta.dirname, "..");
const excerpts = readFileSync(join(spike, "guidelines", "degam-brustschmerz.excerpts.md"), "utf8");
const { assembly } = loadAssembly(join(spike, "registry", "diseases", "angina-stable.assembly.json"));

describe("excerpts", () => {
  it("finds cited ids anywhere in a module and renders only those sections", () => {
    expect(citedIds({ a: [{ cites: ["E10", "E04"] }], b: { cites: ["E04"] } })).toEqual(["E04", "E10"]);
    const text = renderExcerpts(excerpts, ["E10", "E04", "E99"]);
    expect(text).toMatch(/^## E04 /);
    expect(text).toMatch(/## E10 ACS/);
    expect(text).not.toMatch(/## E01/);
    expect(parseExcerpts(excerpts).size).toBeGreaterThanOrEqual(20);
  });
});

describe("exposures relative to age", () => {
  it("smoking years = min(30, age - 16); hypertension years ago = min(5, age - 18)", () => {
    expect(deriveExposures(assembly, 58).smoking).toMatchObject({ years: 30, startAge: 28, packYears: 30 });
    expect(deriveExposures(assembly, 25).smoking).toMatchObject({ years: 9, startAge: 16, packYears: 9 });
    expect(deriveExposures(assembly, 20).hypertension).toMatchObject({ yearsAgo: 2, onsetAge: 18 });
    expect(deriveExposures(assembly, 18).hypertension?.yearsAgo).toBe(0);
  });
  it("fills the placeholders and fails on a missing parameter", () => {
    const r = resolveAssembly(assembly, 25);
    expect(r.extraFacts.find((f) => f.id === "F-smoking")?.lay).toBe("Twenty a day, for 9 years.");
    expect(() => resolveAssembly({ ...assembly, exposures: {} }, 25)).toThrow(/placeholder/);
  });
});
