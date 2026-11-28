/**
 * Diagnostic orders (OD-10 / D-CM45, D-CM50, #77): the one place that turns `medical.diagnostics` of a case into the
 * `DiagnosticResult` a student sees. A pure lookup: no LLM, no session state, no randomness, and nothing here can
 * change what the patient knows or says. CONTRACTS §2 0.3.10.
 *
 * Since #132 (D-LM4): X-ray / MRI orders can name a region (`ImagingRegion`), and `indicationFor` rates an order
 * against the case's `indications` list. The rating is tutor data for the order log: `lookupDiagnostic` never reads
 * it, so no result can carry it.
 */
import type { DiagnosticMethod, DiagnosticResult, Imaging, ImagingRegion, LabValue, MvpCaseFile } from "@vip/shared";

/**
 * Whether a method is imaging (the only orders a region applies to).
 * @param method Order method.
 * @returns True for xray / mri.
 */
function isImaging(method: DiagnosticMethod): method is "xray" | "mri" {
  return method === "xray" || method === "mri";
}

/**
 * Build the student-visible result of one imaging entry, field by field (a case entry may carry extra keys).
 * @param method X-ray or MRI.
 * @param img The case entry.
 * @param region Region to label the result with, if any.
 * @returns The result.
 */
function imagingResult(method: "xray" | "mri", img: Imaging, region: ImagingRegion | undefined): DiagnosticResult {
  return {
    method,
    ...(region ? { region } : {}),
    available: true,
    report: { findings: img.report, ...(img.impression ? { impression: img.impression } : {}) },
  };
}

/**
 * Look up the result of one order in the case file.
 *
 * X-ray / MRI with a region R resolve in this order: (1) the case entry for R; (2) reserved for the image bank's
 * normal study of (modality, R), #133; (3) the case's region-less entry, labelled with R; (4) not available.
 * Without a region: the region-less entry, else the first entry of the modality (labelled with that entry's region).
 * @param caseFile The case being played (not mutated).
 * @param method What the student ordered.
 * @param region X-ray / MRI only: the region to image. Ignored for labs / ecg, whose results never carry a region.
 * @returns The result; `available: false` (plus the ordered region for imaging, nothing else) when the case defines
 *   none for this order.
 */
export function lookupDiagnostic(caseFile: MvpCaseFile, method: DiagnosticMethod, region?: ImagingRegion): DiagnosticResult {
  const d = caseFile.medical.diagnostics;
  if (method === "labs") {
    if (d.labs.length === 0) return { method, available: false };
    // Field by field, never a spread: a case row may carry extra keys (the schema is loose), and no marker for
    // abnormal values may ever reach the student.
    const labs = d.labs.map((l): LabValue => ({ name: l.name, value: l.value, unit: l.unit, ref: l.ref }));
    return { method, available: true, ...(d.labsPanel ? { title: d.labsPanel } : {}), labs };
  }
  if (method === "ecg") {
    return d.ecg ? { method, available: true, report: { findings: d.ecg.report } } : { method, available: false };
  }
  if (!isImaging(method)) return { method, available: false }; // unreachable for a valid method; keeps the lookup total
  const entries = (d.imaging ?? []).filter((i) => i.modality === method);
  const catchAll = entries.find((i) => i.region === undefined);
  if (region === undefined) {
    const img = catchAll ?? entries[0];
    return img ? imagingResult(method, img, img.region) : { method, available: false };
  }
  // (1) The case's own entry for this region.
  const own = entries.find((i) => i.region === region);
  if (own) return imagingResult(method, own, region);
  // (2) SEAM, not built yet (#133, image bank): the bank's normal study for (method, region) goes here, before the
  //     case's catch-all, so a region nobody wrote an entry for still gets a fitting normal report (and image).
  // (3) The case's region-less entry answers every other region.
  if (catchAll) return imagingResult(method, catchAll, region);
  // (4) Nothing defined.
  return { method, region, available: false };
}

/**
 * Rate one order against the case's `medical.diagnostics.indications` (#132). Tutor data for the order log and the
 * debrief: never part of a `DiagnosticResult`, never sent to the student.
 * @param caseFile The case being played (not mutated).
 * @param method What was ordered.
 * @param region X-ray / MRI: the ordered region; an imaging indication matches on method and region. Ignored for
 *   labs / ecg, which match on the method alone.
 * @returns The listed level, "not_relevant" for an order the list does not name, undefined when the case has no list.
 */
export function indicationFor(
  caseFile: MvpCaseFile,
  method: DiagnosticMethod,
  region?: ImagingRegion,
): "must" | "plausible" | "not_relevant" | undefined {
  const list = caseFile.medical.diagnostics.indications;
  if (!list) return undefined;
  const hit = list.find((i) => i.method === method && (!isImaging(method) || (region !== undefined && i.region === region)));
  return hit?.level ?? "not_relevant";
}
