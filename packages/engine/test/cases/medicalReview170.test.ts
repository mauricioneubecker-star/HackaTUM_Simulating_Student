/**
 * #170 (T-CM87): regression tests for the AI medical review fixes of the three demo cases (D-CM67). Structure and
 * the review's key facts only; the lay wording lives in cases/phrases/generate.mjs and is covered by phrases.test.ts.
 */
import { describe, expect, it } from "vitest";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { validateCase } from "../../src/cases/validate.js";
import { imageBankEntry } from "../../src/diagnostics/imageBank.js";
import { lookupDiagnostic } from "../../src/diagnostics/lookup.js";

/**
 * @param caseId Demo case id.
 * @param id Fact id.
 * @returns The fact of the case, or undefined.
 */
function fact(caseId: string, id: string) {
  return loadRepoCase(caseId).medical.facts.find((f) => f.id === id);
}

describe("medical review fixes (#170)", () => {
  it("t2dm F-weight: overweight (BMI about 30) plus about 4 kg unintended loss", () => {
    const f = fact("t2dm-newonset-001", "F-weight");
    expect(f?.truth).toMatch(/BMI about 30/);
    expect(f?.truth).toMatch(/4 kg/);
    expect(f?.lay).toMatch(/carried a bit too much/);
  });

  it("t2dm doorNote does not state an age that contradicts Sabine Wolf (54)", () => {
    expect(loadRepoCase("t2dm-newonset-001").medical.scenario.doorNote).not.toMatch(/early 50s/);
  });

  it("pneumonia chest findings sit on the right lower back, just below the scapula", () => {
    const exam = loadRepoCase("pneumonia-cap-001").medical.exam;
    for (const id of ["X-lung-ausc", "X-lung-perc"]) expect(exam.find((x) => x.id === id)?.finding).toMatch(/right lower back, just below the scapula/);
  });

  it("the pneumonia chest X-ray: a female film must not be shown for male Walter (since #194 the lookup drops it for him)", () => {
    const c = loadRepoCase("pneumonia-cap-001");
    const chest = c.medical.diagnostics.imaging?.find((i) => i.modality === "xray" && i.region === "chest");
    const walter = c.personas.find((p) => p.person.sex === "male");
    expect(walter).toBeDefined();
    // Either the entry names no film, or it names a female film that the lookup drops for Walter.
    const film = chest?.imageBankId === undefined ? undefined : imageBankEntry(chest.imageBankId);
    expect(film === undefined || film.sex === "female").toBe(true);
    expect("image" in lookupDiagnostic(c, "xray", "chest", { patientSex: walter?.person.sex })).toBe(false);
  });

  it("angina F-family: father's MI at 52 in the truth and in every lay text", () => {
    const c = loadRepoCase("angina-stable-001");
    expect(fact("angina-stable-001", "F-family")?.truth).toMatch(/at 52/);
    for (const p of c.personas) {
      const lay = p.factOverrides?.["F-family"]?.lay ?? fact("angina-stable-001", "F-family")?.lay;
      expect(lay, p.id).toMatch(/fifty-two/);
    }
  });

  it.each(["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"])("%s: Hb reference names both sexes and the case validates", (caseId) => {
    const c = loadRepoCase(caseId);
    const hb = c.medical.diagnostics.labs?.find((l) => l.name === "haemoglobin");
    expect(hb?.ref).toBe("13.5-17.5 (m) / 12.0-15.5 (f)");
    expect(validateCase(c).ok).toBe(true);
  });

  it.each([
    ["angina-stable-001", ["creatinine", "potassium", "total cholesterol", "HDL cholesterol"]],
    ["pneumonia-cap-001", ["creatinine", "sodium"]],
    ["t2dm-newonset-001", ["urine albumin/creatinine ratio", "LDL cholesterol", "triglycerides", "ALT", "eGFR"]],
  ])("%s: the reviewed lab rows are present", (caseId, names) => {
    const labs = loadRepoCase(caseId).medical.diagnostics.labs?.map((l) => l.name) ?? [];
    for (const n of names) expect(labs, n).toContain(n);
  });
});
