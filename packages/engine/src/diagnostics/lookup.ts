/**
 * Diagnostic orders (OD-10 / D-CM45, D-CM50, #77): the one place that turns `medical.diagnostics` of a case into the
 * `DiagnosticResult` a student sees. A pure lookup: no LLM, no session state, no randomness, and nothing here can
 * change what the patient knows or says. CONTRACTS §2 0.3.10.
 *
 * Since #132 (D-LM4): X-ray / MRI orders can name a region (`ImagingRegion`), and `indicationFor` rates an order
 * against the case's `indications` list. The rating is tutor data for the order log: `lookupDiagnostic` never reads
 * it, so no result can carry it.
 *
 * Since #133 (D-LM4): a result can carry an image of the image bank (`imageBank.ts`, a static table, so the lookup
 * stays pure and synchronous): the case entry's own image (`imageBankId`), or the bank's normal study for a region
 * the case has no entry for. Only the report text, the image URL and the attribution line come from the bank.
 *
 * Since #194 (D-LM7): a film that visibly shows one sex is only shown to a patient of that sex; the persona's sex picks
 * the bank's counterpart film (with its own report), else the case's report is shown without an image.
 */
import type { DiagnosticMethod, DiagnosticResult, Imaging, ImagingRegion, LabValue, MvpCaseFile, Sex } from "@vip/shared";
import { diagnosticImage, forPatientSex, imageBankEntry, normalStudy } from "./imageBank.js";

/**
 * Whether a method is imaging (the only orders a region applies to).
 * @param method Order method.
 * @returns True for xray / mri.
 */
function isImaging(method: DiagnosticMethod): method is "xray" | "mri" {
  return method === "xray" || method === "mri";
}

/**
 * Build the student-visible result of one imaging report, field by field (a case entry may carry extra keys). The
 * same shape for a case entry and for a bank study, so a student cannot tell the two apart.
 * @param method X-ray or MRI.
 * @param text Findings (`report`) and conclusion of the case entry or of the bank study.
 * @param region Region to label the result with, if any.
 * @param image The image that belongs to the report, if any.
 * @returns The result.
 */
function imagingResult(
  method: "xray" | "mri",
  text: Pick<Imaging, "report" | "impression">,
  region: ImagingRegion | undefined,
  image?: DiagnosticResult["image"],
): DiagnosticResult {
  return {
    method,
    ...(region ? { region } : {}),
    available: true,
    report: { findings: text.report, ...(text.impression ? { impression: text.impression } : {}) },
    ...(image ? { image } : {}),
  };
}

/**
 * Result of one case entry: its report, plus the bank image it names (`imageBankId`; R12 checks that the id exists
 * and fits the entry, an unknown id simply gives no image). Since #194 a film of the other sex is swapped for its
 * counterpart, whose own report and impression go with it, or dropped (the case's report stays).
 * @param method X-ray or MRI.
 * @param img The case entry.
 * @param region Region to label the result with, if any.
 * @param patientSex The persona's sex, if known.
 * @returns The result.
 */
function caseEntryResult(method: "xray" | "mri", img: Imaging, region: ImagingRegion | undefined, patientSex: Sex | undefined): DiagnosticResult {
  const bank = img.imageBankId === undefined ? undefined : imageBankEntry(img.imageBankId);
  const shown = bank === undefined ? undefined : forPatientSex(bank, patientSex);
  if (shown === undefined) return imagingResult(method, img, region);
  return imagingResult(method, shown === bank ? img : shown, region, diagnosticImage(shown));
}

/**
 * Look up the result of one order in the case file.
 *
 * X-ray / MRI with a region R resolve in this order: (1) the case entry for R, with its image if it names one
 * (`imageBankId`); (2) the image bank's normal study of (modality, R): report, impression and image from the bank
 * (#133); (3) the case's region-less entry, labelled with R, no image; (4) not available.
 * Without a region: the region-less entry, else the first entry of the modality (labelled with that entry's region).
 * @param caseFile The case being played (not mutated).
 * @param method What the student ordered.
 * @param region X-ray / MRI only: the region to image. Ignored for labs / ecg, whose results never carry a region.
 * @param opts `otherRegion` (#135, X-ray / MRI without `region` only): the order names a body part that is no
 *   `ImagingRegion` ("shoulder"). It resolves to the case's region-less entry (which answers every region nobody
 *   defined), else not available; never to the entry of another region. `patientSex` (#194): the persona's sex,
 *   so a film that shows the other sex is not shown (see `forPatientSex`).
 * @returns The result; `available: false` (plus the ordered region for imaging, nothing else) when the case defines
 *   none for this order.
 */
export function lookupDiagnostic(
  caseFile: MvpCaseFile,
  method: DiagnosticMethod,
  region?: ImagingRegion,
  opts: { otherRegion?: boolean; patientSex?: Sex } = {},
): DiagnosticResult {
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
    const img = catchAll ?? (opts.otherRegion ? undefined : entries[0]);
    return img ? caseEntryResult(method, img, img.region, opts.patientSex) : { method, available: false };
  }
  // (1) The case's own entry for this region.
  const own = entries.find((i) => i.region === region);
  if (own) return caseEntryResult(method, own, region, opts.patientSex);
  // (2) The bank's normal study for (method, region), before the case's catch-all, so a region nobody wrote an entry
  //     for gets a fitting normal report and image (#133). A case in which a normal study of a region would
  //     contradict the story needs its own entry for that region (step 1).
  const normal = normalStudy(method, region, opts.patientSex);
  if (normal) return imagingResult(method, normal, region, diagnosticImage(normal));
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
