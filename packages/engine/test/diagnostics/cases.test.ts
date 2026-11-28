/**
 * #79 (OD-10): the three demo cases define all four orderable results and stay valid. Structure only, no wording
 * asserts: the texts are agent-drafted and unreviewed, so the medical teammate may reword them.
 */
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { validateCase } from "../../src/cases/validate.js";
import { lookupDiagnostic } from "../../src/diagnostics/lookup.js";

const CASE_IDS = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];

describe.each(CASE_IDS)("diagnostics of %s (#79)", (caseId) => {
  const c = loadRepoCase(caseId);

  it("validates without errors and without a warning on medical.diagnostics", () => {
    const r = validateCase(c);
    expect(r.ok).toBe(true);
    expect(r.warnings.filter((w) => w.path.startsWith("medical.diagnostics"))).toEqual([]);
  });

  it("lookupDiagnostic finds a result for every method", () => {
    for (const method of DIAGNOSTIC_METHODS) expect(lookupDiagnostic(c, method).available, method).toBe(true);
  });
});
