/**
 * #132 (D-LM4): `indicationFor` rates one order against the case's `medical.diagnostics.indications`. Tutor data for
 * the order log; it never becomes part of a `DiagnosticResult`.
 */
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { MvpCaseFile, OrderIndication } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { indicationFor } from "../../src/index.js";

/**
 * A deep copy of the t2dm case with a test-only indications list.
 * @param indications The list, or undefined for a case without one.
 * @returns The case.
 */
function testCase(indications: OrderIndication[] | undefined): MvpCaseFile {
  const c = structuredClone(loadRepoCase("t2dm-newonset-001"));
  if (indications === undefined) delete c.medical.diagnostics.indications;
  else c.medical.diagnostics.indications = indications;
  return c;
}

const LIST: OrderIndication[] = [
  { method: "labs", level: "must" },
  { method: "ecg", level: "plausible" },
  { method: "xray", region: "chest", level: "must" },
  { method: "mri", region: "knee", level: "plausible" },
];

describe("indicationFor (#132)", () => {
  it("undefined for every order when the case has no indications list", () => {
    const c = testCase(undefined);
    for (const method of DIAGNOSTIC_METHODS) {
      expect(indicationFor(c, method)).toBeUndefined();
      for (const region of IMAGING_REGIONS) expect(indicationFor(c, method, region)).toBeUndefined();
    }
  });
  it("labs / ecg match on the method alone, whatever region comes with the order", () => {
    const c = testCase(LIST);
    expect(indicationFor(c, "labs")).toBe("must");
    expect(indicationFor(c, "labs", "knee")).toBe("must");
    expect(indicationFor(c, "ecg")).toBe("plausible");
    expect(indicationFor(c, "ecg", "chest")).toBe("plausible");
  });
  it("xray / mri match on method and region", () => {
    const c = testCase(LIST);
    expect(indicationFor(c, "xray", "chest")).toBe("must");
    expect(indicationFor(c, "mri", "knee")).toBe("plausible");
    expect(indicationFor(c, "xray", "knee")).toBe("not_relevant");
    expect(indicationFor(c, "mri", "chest")).toBe("not_relevant");
  });
  it("an imaging order without a region matches no indication", () => {
    const c = testCase(LIST);
    expect(indicationFor(c, "xray")).toBe("not_relevant");
    expect(indicationFor(c, "mri")).toBe("not_relevant");
  });
  it("an empty list rates everything not_relevant", () => {
    const c = testCase([]);
    for (const method of DIAGNOSTIC_METHODS) expect(indicationFor(c, method, "chest")).toBe("not_relevant");
  });
  it("pure: the case file is not mutated", () => {
    const c = testCase(LIST);
    const before = JSON.stringify(c);
    indicationFor(c, "xray", "chest");
    expect(JSON.stringify(c)).toBe(before);
  });
});
