/**
 * #77 (OD-10): `lookupDiagnostic` is a pure lookup from the case file to what the student sees.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { MvpCaseFile } from "@vip/shared";
import { IMAGE_BANK, normalStudy } from "../../src/diagnostics/imageBank.js";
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
      // MRI lumbar_spine: a pair the image bank has no normal study for (#133; X-ray covers every region since #134).
      expect(normalStudy("mri", "lumbar_spine")).toBeUndefined();
      const withMriCatchAll = testCase({ ...REGIONAL, imaging: [...REGIONAL.imaging, { modality: "mri", report: "Test scan of any other part." }] });
      expect(lookupDiagnostic(withMriCatchAll, "mri", "lumbar_spine")).toEqual({
        method: "mri",
        region: "lumbar_spine",
        available: true,
        report: { findings: "Test scan of any other part." },
      });
    });
    it("a region with neither its own nor a region-less entry: available false, with the region", () => {
      const c = testCase(REGIONAL);
      // lumbar_spine: the image bank has no normal study for it (#133), so nothing answers.
      expect(normalStudy("mri", "lumbar_spine")).toBeUndefined();
      expect(lookupDiagnostic(c, "mri", "lumbar_spine")).toEqual({ method: "mri", region: "lumbar_spine", available: false });
      expect(lookupDiagnostic(testCase({ labs: [] }), "mri", "lumbar_spine")).toEqual({ method: "mri", region: "lumbar_spine", available: false });
    });
    it("without a region: the region-less entry (no region in the result), as before", () => {
      const c = testCase(REGIONAL);
      expect(lookupDiagnostic(c, "xray")).toEqual({ method: "xray", available: true, report: { findings: "Test film of any other part." } });
      expect(lookupDiagnostic(testCase(FULL), "xray")).toEqual(lookupDiagnostic(testCase(FULL), "xray", undefined));
    });
    it("without a region and without a region-less entry: the first entry of the modality, with that entry's region", () => {
      expect(lookupDiagnostic(testCase(REGIONAL), "mri")).toEqual({ method: "mri", region: "knee", available: true, report: { findings: "Test knee scan." } });
    });
    it("#135 otherRegion (a body part that is no region): the region-less entry, else not available, never another region's entry", () => {
      const c = testCase(REGIONAL);
      expect(lookupDiagnostic(c, "xray", undefined, { otherRegion: true })).toEqual({ method: "xray", available: true, report: { findings: "Test film of any other part." } });
      expect(lookupDiagnostic(c, "mri", undefined, { otherRegion: true })).toEqual({ method: "mri", available: false });
      // A known region is looked up as always; labs / ecg ignore the option.
      expect(lookupDiagnostic(c, "mri", "knee", { otherRegion: true })).toEqual(lookupDiagnostic(c, "mri", "knee"));
      expect(lookupDiagnostic(testCase(FULL), "ecg", undefined, { otherRegion: true })).toEqual(lookupDiagnostic(testCase(FULL), "ecg"));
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

  describe("image bank (#133, D-LM4)", () => {
    const chestNormal = normalStudy("xray", "chest");
    if (!chestNormal) throw new Error("the image bank has no normal chest X-ray");
    const chestImage = { url: `/api/diagnostic-images/${chestNormal.id}`, attribution: chestNormal.attribution };
    const WITH_IMAGE = {
      ...FULL,
      imaging: [
        { modality: "xray", region: "chest", imageBankId: chestNormal.id, report: "Test chest film.", impression: "Test chest impression." },
        { modality: "xray", report: "Test film of any other part." },
        { modality: "mri", report: "Test scan findings." },
      ],
    };
    const NO_CHEST = { ...FULL, imaging: [{ modality: "xray", report: "Test film of any other part." }, { modality: "xray", region: "knee", report: "Test knee film." }] };

    it("a case entry with imageBankId: the case's text plus the image (URL under the fixed path, attribution)", () => {
      expect(lookupDiagnostic(testCase(WITH_IMAGE), "xray", "chest")).toEqual({
        method: "xray",
        region: "chest",
        available: true,
        report: { findings: "Test chest film.", impression: "Test chest impression." },
        image: chestImage,
      });
    });
    it("a case entry without imageBankId wins over the bank's normal study and has no image", () => {
      const own = { modality: "xray", region: "chest", report: "Test chest film with a finding." };
      const r = lookupDiagnostic(testCase({ ...FULL, imaging: [own] }), "xray", "chest");
      expect(r).toEqual({ method: "xray", region: "chest", available: true, report: { findings: "Test chest film with a finding." } });
      expect("image" in r).toBe(false);
    });
    it("a region the case does not define: the bank's normal study answers, before the region-less entry", () => {
      const want = {
        method: "xray",
        region: "chest",
        available: true,
        report: { findings: chestNormal.report, impression: chestNormal.impression },
        image: chestImage,
      };
      expect(lookupDiagnostic(testCase(NO_CHEST), "xray", "chest")).toEqual(want);
      // also for a case without any imaging entry
      expect(lookupDiagnostic(testCase({ labs: [] }), "xray", "chest")).toEqual(want);
    });
    it("a region with neither a case entry nor a normal study: the region-less entry, without an image", () => {
      // MRI lumbar_spine: no normal study in the bank (X-ray covers every region since #134).
      expect(normalStudy("mri", "lumbar_spine")).toBeUndefined();
      const c = testCase({ ...NO_CHEST, imaging: [...NO_CHEST.imaging, { modality: "mri", report: "Test scan of any other part." }] });
      const r = lookupDiagnostic(c, "mri", "lumbar_spine");
      expect(r).toEqual({ method: "mri", region: "lumbar_spine", available: true, report: { findings: "Test scan of any other part." } });
      expect("image" in r).toBe(false);
    });
    it("a bank fallback and a case entry with the same image give the same result shape (no way to tell them apart)", () => {
      const own = { modality: "xray", region: "chest", imageBankId: chestNormal.id, report: chestNormal.report, impression: chestNormal.impression };
      expect(lookupDiagnostic(testCase({ ...FULL, imaging: [own] }), "xray", "chest")).toEqual(lookupDiagnostic(testCase(NO_CHEST), "xray", "chest"));
    });
    it("without a region: the entry that answers keeps its image; the region-less entry never has one", () => {
      const onlyChest = { ...FULL, imaging: [WITH_IMAGE.imaging[0]] };
      expect(lookupDiagnostic(testCase(onlyChest), "xray").image).toEqual(chestImage);
      expect("image" in lookupDiagnostic(testCase(WITH_IMAGE), "xray")).toBe(false);
    });
    it("an imageBankId the bank does not know gives the report without an image (R12 rejects such a case on load)", () => {
      const c = testCase({ ...FULL, imaging: [{ modality: "xray", region: "chest", imageBankId: "ib-00000000", report: "Test chest film." }] });
      expect(lookupDiagnostic(c, "xray", "chest")).toEqual({ method: "xray", region: "chest", available: true, report: { findings: "Test chest film." } });
    });
    it("no bank metadata ever reaches a result: only method, region, available, report and image { url, attribution }", () => {
      const cases = [testCase(WITH_IMAGE), testCase(NO_CHEST), testCase({ labs: [] })];
      for (const c of cases)
        for (const method of ["xray", "mri"] as const)
          for (const region of [undefined, ...IMAGING_REGIONS]) {
            const r = lookupDiagnostic(c, method, region);
            const where = `${method} ${region}`;
            expect(Object.keys(r).filter((k) => !["method", "region", "available", "report", "image"].includes(k)), where).toEqual([]);
            if (r.report) expect(Object.keys(r.report).filter((k) => k !== "findings" && k !== "impression"), where).toEqual([]);
            if (r.image) {
              expect(Object.keys(r.image).sort(), where).toEqual(["attribution", "url"]);
              expect(r.image.url, where).toMatch(/^\/api\/diagnostic-images\/ib-[0-9a-f]{4,8}$/);
            }
            const text = JSON.stringify(r);
            expect(text, where).not.toMatch(/"(normal|note|checked|sourceUrl|licence|author|file|view|id|modality|imageBankId)"/);
            for (const e of IMAGE_BANK) {
              expect(text, where).not.toContain(e.sourceUrl);
              if (e.note) expect(text, where).not.toContain(e.note);
            }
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
