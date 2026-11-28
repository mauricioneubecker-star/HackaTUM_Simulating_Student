/**
 * #77 (OD-10): `lookupDiagnostic` is a pure lookup from the case file to what the student sees.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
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
  describe("imaging regions (#132)", () => {
    const REGIONAL = {
      ...FULL,
      imaging: [
        { modality: "xray", region: "chest", report: "Test chest film.", impression: "Test chest impression." },
        { modality: "xray", report: "Test film of any other part." },
        { modality: "xray", region: "knee", report: "Test knee film." },
        { modality: "mri", region: "knee", report: "Test knee scan." },
      ],
      indications: [{ method: "xray", region: "chest", level: "must" }],
    };

    it("the case entry with the ordered region wins over the region-less entry", () => {
      const c = testCase(REGIONAL);
      expect(lookupDiagnostic(c, "xray", "chest")).toEqual({
        method: "xray",
        region: "chest",
        available: true,
        report: { findings: "Test chest film.", impression: "Test chest impression." },
      });
      expect(lookupDiagnostic(c, "xray", "knee")).toEqual({ method: "xray", region: "knee", available: true, report: { findings: "Test knee film." } });
    });
    it("a region without its own entry gets the region-less entry, labelled with the ordered region", () => {
      expect(lookupDiagnostic(testCase(REGIONAL), "xray", "hand")).toEqual({
        method: "xray",
        region: "hand",
        available: true,
        report: { findings: "Test film of any other part." },
      });
    });
    it("a region with neither its own nor a region-less entry: available false, with the region", () => {
      const c = testCase(REGIONAL);
      expect(lookupDiagnostic(c, "mri", "head")).toEqual({ method: "mri", region: "head", available: false });
      expect(lookupDiagnostic(testCase({ labs: [] }), "xray", "chest")).toEqual({ method: "xray", region: "chest", available: false });
    });
    it("without a region: the region-less entry (no region in the result), as before", () => {
      const c = testCase(REGIONAL);
      expect(lookupDiagnostic(c, "xray")).toEqual({ method: "xray", available: true, report: { findings: "Test film of any other part." } });
      expect(lookupDiagnostic(testCase(FULL), "xray")).toEqual(lookupDiagnostic(testCase(FULL), "xray", undefined));
    });
    it("without a region and without a region-less entry: the first entry of the modality, with that entry's region", () => {
      expect(lookupDiagnostic(testCase(REGIONAL), "mri")).toEqual({ method: "mri", region: "knee", available: true, report: { findings: "Test knee scan." } });
    });
    it("labs and ecg ignore a region and never return one", () => {
      const c = testCase(REGIONAL);
      for (const method of ["labs", "ecg"] as const) {
        const r = lookupDiagnostic(c, method, "chest");
        expect(r).toEqual(lookupDiagnostic(c, method));
        expect("region" in r).toBe(false);
      }
      expect(lookupDiagnostic(testCase({ labs: [] }), "ecg", "chest")).toEqual({ method: "ecg", available: false });
    });
    it("no result ever carries an indication", () => {
      const c = testCase(REGIONAL);
      for (const method of DIAGNOSTIC_METHODS)
        for (const region of [undefined, ...IMAGING_REGIONS]) {
          const r = lookupDiagnostic(c, method, region);
          expect(JSON.stringify(r), `${method} ${region}`).not.toMatch(/indication|must|plausible|level/);
        }
    });
  });

  it("pure: same output on every call, the case file is not mutated", () => {
    const c = testCase(FULL);
    const before = JSON.stringify(c);
    for (const method of DIAGNOSTIC_METHODS) expect(lookupDiagnostic(c, method)).toEqual(lookupDiagnostic(c, method));
    expect(JSON.stringify(c)).toBe(before);
  });
});
