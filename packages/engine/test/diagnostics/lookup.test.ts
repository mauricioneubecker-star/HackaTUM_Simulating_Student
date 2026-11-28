/**
 * #77 (OD-10): `lookupDiagnostic` is a pure lookup from the case file to what the student sees.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS } from "@vip/shared";
import type { MvpCaseFile } from "@vip/shared";
import { lookupDiagnostic } from "../../src/diagnostics/lookup.js";

const REPO = resolve(import.meta.dirname, "../../../..");

/** A deep copy of the t2dm case with test-only diagnostics (text invented here). */
function testCase(diagnostics: unknown): MvpCaseFile {
  const c = JSON.parse(readFileSync(resolve(REPO, "cases/t2dm-newonset-001.case.json"), "utf8"));
  c.medical.diagnostics = diagnostics;
  return c as MvpCaseFile;
}

const FULL = {
  labs: [
    { name: "Test value A", value: 5.1, unit: "mmol/L", ref: "3.5-5.0", abnormal: true, flag: "H" },
    { name: "Test value B", value: "negative", unit: "", ref: "negative" },
  ],
  labsPanel: "Test panel",
  ecg: { record: "PTB-XL:TBD", report: "Test tracing, regular." },
  imaging: [
    { modality: "xray", report: "Test film findings.", impression: "Test film impression." },
    { modality: "mri", report: "Test scan findings." },
  ],
};

describe("lookupDiagnostic (#77, OD-10)", () => {
  it("labs: copies name, value, unit and ref only, so no marker for abnormal values can come through", () => {
    const r = lookupDiagnostic(testCase(FULL), "labs");
    expect(r).toEqual({
      method: "labs",
      available: true,
      title: "Test panel",
      labs: [
        { name: "Test value A", value: 5.1, unit: "mmol/L", ref: "3.5-5.0" },
        { name: "Test value B", value: "negative", unit: "", ref: "negative" },
      ],
    });
    expect(JSON.stringify(r)).not.toMatch(/abnormal|flag/);
  });
  it("labs: no title without labsPanel", () => {
    const r = lookupDiagnostic(testCase({ ...FULL, labsPanel: undefined }), "labs");
    expect(r.available).toBe(true);
    expect("title" in r).toBe(false);
  });
  it("ecg: findings from ecg.report, no impression and no record id", () => {
    expect(lookupDiagnostic(testCase(FULL), "ecg")).toEqual({ method: "ecg", available: true, report: { findings: "Test tracing, regular." } });
  });
  it("xray / mri: report becomes findings, impression only when the case has one", () => {
    const c = testCase(FULL);
    expect(lookupDiagnostic(c, "xray")).toEqual({
      method: "xray",
      available: true,
      report: { findings: "Test film findings.", impression: "Test film impression." },
    });
    expect(lookupDiagnostic(c, "mri")).toEqual({ method: "mri", available: true, report: { findings: "Test scan findings." } });
  });
  it("a method the case does not define: available false and nothing else", () => {
    const c = testCase({ labs: [] });
    for (const method of DIAGNOSTIC_METHODS) expect(lookupDiagnostic(c, method)).toEqual({ method, available: false });
    expect(lookupDiagnostic(testCase({ ...FULL, imaging: [FULL.imaging[0]] }), "mri")).toEqual({ method: "mri", available: false });
  });
  it("pure: same output on every call, the case file is not mutated", () => {
    const c = testCase(FULL);
    const before = JSON.stringify(c);
    for (const method of DIAGNOSTIC_METHODS) expect(lookupDiagnostic(c, method)).toEqual(lookupDiagnostic(c, method));
    expect(JSON.stringify(c)).toBe(before);
  });
});
