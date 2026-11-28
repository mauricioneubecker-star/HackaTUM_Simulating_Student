/**
 * #79 (OD-10): the three demo cases define all four orderable results and stay valid. Structure only, no wording
 * asserts: the texts are agent-drafted and unreviewed, so the medical teammate may reword them.
 */
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS, IMAGING_MODALITIES, IMAGING_REGIONS } from "@vip/shared";
import type { Imaging, ImagingModality, ImagingRegion, MvpCaseFile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { validateCase } from "../../src/cases/validate.js";
import { imageBankEntry, normalStudy } from "../../src/diagnostics/imageBank.js";
import { indicationFor, lookupDiagnostic } from "../../src/diagnostics/lookup.js";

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

  it("every imaging order with a region is answered with that region; the MRI catch-all covers every region (#132)", () => {
    for (const method of IMAGING_MODALITIES)
      for (const region of IMAGING_REGIONS) {
        const r = lookupDiagnostic(c, method, region);
        expect(r.region, `${method} ${region}`).toBe(region);
        // X-ray: the case's own entry or the image bank's normal study answers every region (#133, #192); MRI: the
        // case's catch-all answers every region the bank has no normal study for.
        expect(r.available, `${method} ${region}`).toBe(true);
      }
  });

  it("has an indications list, and every must imaging indication resolves to a case entry of that region (#132)", () => {
    const d = c.medical.diagnostics;
    expect(d.indications?.length).toBeGreaterThan(0);
    for (const ind of d.indications ?? []) {
      expect(indicationFor(c, ind.method, ind.region)).toBe(ind.level);
      if (ind.level !== "must" || (ind.method !== "xray" && ind.method !== "mri")) continue;
      expect(caseEntry(c, ind.method, ind.region), `${ind.method} ${ind.region}`).toBeDefined();
    }
  });
});

/**
 * The case's own imaging entry for one region (not the region-less catch-all).
 * @param c Case file.
 * @param modality X-ray or MRI.
 * @param region Region the entry must name.
 * @returns The entry, or undefined.
 */
function caseEntry(c: MvpCaseFile, modality: ImagingModality, region: ImagingRegion | undefined): Imaging | undefined {
  return c.medical.diagnostics.imaging?.find((i) => i.modality === modality && i.region !== undefined && i.region === region);
}

describe("region entries that keep a normal fallback from contradicting the case (#132)", () => {
  it.each([
    ["t2dm-newonset-001", "xray", "knee"],
    ["t2dm-newonset-001", "mri", "knee"],
    ["pneumonia-cap-001", "mri", "chest"],
    ["pneumonia-cap-001", "xray", "chest"],
    ["angina-stable-001", "xray", "chest"],
  ] as const)("%s: %s %s is the case's own entry, not the catch-all", (caseId, modality, region) => {
    const c = loadRepoCase(caseId);
    const entry = caseEntry(c, modality, region);
    expect(entry).toBeDefined();
    const catchAll = c.medical.diagnostics.imaging?.find((i) => i.modality === modality && i.region === undefined);
    const r = lookupDiagnostic(c, modality, region);
    expect(r.report?.findings).toBe(entry?.report);
    if (catchAll) expect(r.report?.findings).not.toBe(catchAll.report);
  });

  it.each([
    ["angina-stable-001", { labs: "must", ecg: "must", "xray:chest": "plausible" }],
    ["pneumonia-cap-001", { "xray:chest": "must", labs: "must", ecg: "plausible" }],
    ["t2dm-newonset-001", { labs: "must", ecg: "plausible" }],
  ] as const)("%s: the indications are the agreed table (#132 plan)", (caseId, want) => {
    const got = Object.fromEntries(
      (loadRepoCase(caseId).medical.diagnostics.indications ?? []).map((i) => [i.region ? `${i.method}:${i.region}` : i.method, i.level]),
    );
    expect(got).toEqual(want);
  });
});

describe("images of the demo cases (#133, D-LM4)", () => {
  it.each(["angina-stable-001", "t2dm-newonset-001"])("%s: the chest X-ray is the bank's normal film of the persona's sex, with the report written from that image (#194)", (caseId) => {
    const c = loadRepoCase(caseId);
    const entry = caseEntry(c, "xray", "chest");
    expect(entry?.imageBankId).toBe(normalStudy("xray", "chest")?.id);
    expect(c.personas.map((p) => p.person.sex).sort()).toEqual(["female", "male"]);
    for (const p of c.personas) {
      const film = normalStudy("xray", "chest", p.person.sex);
      expect(film?.sex, p.id).toBe(p.person.sex);
      const r = lookupDiagnostic(c, "xray", "chest", { patientSex: p.person.sex });
      expect(r.image, p.id).toEqual({ url: `/api/diagnostic-images/${film?.id}`, attribution: film?.attribution });
      expect(r.report, p.id).toEqual({ findings: film?.report, impression: film?.impression });
    }
    // Both normal films carry the same words, so both personas read the case's report.
    expect([entry?.report, entry?.impression]).toEqual([normalStudy("xray", "chest", "male")?.report, normalStudy("xray", "chest", "male")?.impression]);
  });

  it("pneumonia: the chest X-ray shows the female film to Margaret and no image to Walter (#170, #194); both read the report", () => {
    const c = loadRepoCase("pneumonia-cap-001");
    const entry = caseEntry(c, "xray", "chest");
    expect(entry?.imageBankId).toBe("ib-b90c");
    const sexOf = (id: string) => c.personas.find((p) => p.id === id)?.person.sex;
    expect([sexOf("P-chatty"), sexOf("P-withdrawn")]).toEqual(["female", "male"]);
    const her = lookupDiagnostic(c, "xray", "chest", { patientSex: sexOf("P-chatty") });
    expect(her.image?.url).toBe("/api/diagnostic-images/ib-b90c");
    const him = lookupDiagnostic(c, "xray", "chest", { patientSex: sexOf("P-withdrawn") });
    expect("image" in him).toBe(false);
    for (const r of [her, him]) {
      expect(r.report).toEqual({ findings: entry?.report, impression: entry?.impression });
      // The report describes, it does not name the diagnosis; the side fits the case (right lower lobe).
      const text = `${r.report?.findings} ${r.report?.impression}`;
      expect(text).not.toMatch(/pneumoni|infect|bacteri|pneumococc/i);
      expect(text).toMatch(/right lower lobe/);
    }
  });

  it("t2dm: the knee entries of the case win over a normal knee study of the bank and show the case's own images (#194)", () => {
    const c = loadRepoCase("t2dm-newonset-001");
    for (const [modality, id] of [["xray", "ib-c4d2"], ["mri", "ib-58c7"]] as const) {
      const entry = caseEntry(c, modality, "knee");
      expect(entry?.imageBankId, modality).toBe(id);
      expect(imageBankEntry(id)?.normal, modality).toBe(false);
      for (const p of c.personas) {
        const r = lookupDiagnostic(c, modality, "knee", { patientSex: p.person.sex });
        expect(r.report, modality).toEqual({ findings: entry?.report, impression: entry?.impression });
        expect(r.image?.url, modality).toBe(`/api/diagnostic-images/${id}`);
      }
    }
  });

  it.each(CASE_IDS)("%s: every imageBankId names a bank image of the entry's modality and region; the review flag follows D-CM67 (#170)", (caseId) => {
    const c = loadRepoCase(caseId);
    for (const img of c.medical.diagnostics.imaging ?? []) {
      if (img.imageBankId === undefined) continue;
      const bank = imageBankEntry(img.imageBankId);
      expect([bank?.modality, bank?.region], img.imageBankId).toEqual([img.modality, img.region]);
    }
    // D-CM67 / #170: all three cases are AI-reviewed.
    expect(c.review).toBe("reviewed");
    expect((c as { meta?: { reviewedBy?: string } }).meta?.reviewedBy).toBe(
      "AI agent review (Claude Opus 5.5, 2026-11-28, #170)",
    );
  });
});
