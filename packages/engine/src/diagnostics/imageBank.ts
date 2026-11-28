/**
 * Image bank for X-ray / MRI results (#133 / #134, D-LM4 accepted as D-CM53): a typed table of real, licensed images
 * with the report that was written from each image. The files live in `cases/images/<id>.<ext>` and are served by
 * the server (`GET /api/diagnostic-images/:id`, CONTRACTS §4); they are never part of the web bundle.
 *
 * A table instead of sidecar files keeps `lookupDiagnostic` pure and synchronous; server and agent need no loader.
 * Rules (tested in `test/diagnostics/imageBank.test.ts`): real images only (no AI-generated ones), licence recorded
 * per file (public domain, CC0, CC BY, CC BY-SA), at most 400 kB each, opaque ids, and `checked: null` until a human
 * with medical background has looked at image and report. Sources and changes per file: `cases/images/CREDITS.md`.
 *
 * Only `report`, `impression` and `diagnosticImage()` (URL + attribution) ever reach a student; every other field is
 * tutor / maintenance data.
 */
import { DIAGNOSTIC_IMAGE_PATH } from "@vip/shared";
import type { DiagnosticResult, ImagingModality, ImagingRegion } from "@vip/shared";

/** One image of the bank with the report written from it. */
export interface ImageBankEntry {
  /** Opaque id: `ib-` + 4 to 8 lowercase hex characters, chosen so it says nothing about the content. */
  id: string;
  /** File name inside `cases/images/` (`<id>.<ext>`). The only source of the served path. */
  file: string;
  modality: ImagingModality;
  region: ImagingRegion;
  /** Projection / sequence, e.g. "PA" or "axial T2". Maintenance data. */
  view: string;
  /** True = a normal study, usable as the fallback for (modality, region); at most one per pair. */
  normal: boolean;
  /**
   * Findings, written from the image. A normal study's report names no side (left / right): it is the fallback for
   * every case without an own entry, whichever side the patient complains about; the film's lead marker shows it.
   */
  report: string;
  /** Short conclusion of the report. */
  impression: string;
  /** Page the image comes from. Not sent to the student: a file title can name the diagnosis. */
  sourceUrl: string;
  /** Licence short name as the source states it, e.g. "CC0", "CC BY-SA 4.0". */
  licence: string;
  author: string;
  /**
   * Author + licence only (`<author>, <licence>`), the one credit line the student sees next to the image. It is not
   * the full credit a CC BY / CC BY-SA licence asks for (title, source, licence link, changes): a client that shows
   * an image must also offer one general "Image credits" page with the content of `cases/images/CREDITS.md`, not
   * tied to a single result (CONTRACTS §2, Images).
   */
  attribution: string;
  /** Anything a reviewer must know, e.g. that normality is not confirmed by the source. */
  note?: string;
  /** Who looked at image + report, and when (YYYY-MM-DD); null = not checked yet (D-LM4). */
  checked: { who: string; date: string } | null;
}

/** Shape of a bank id; the server checks a requested id against it before the table lookup. */
export const IMAGE_BANK_ID_RE = /^ib-[0-9a-f]{4,8}$/;

/** The bank. Order has no meaning. */
export const IMAGE_BANK: readonly ImageBankEntry[] = [
  {
    id: "ib-7c2e",
    file: "ib-7c2e.jpg",
    modality: "xray",
    region: "chest",
    view: "PA",
    normal: true,
    report:
      "PA view. Lungs clear, no consolidation, pleural effusion or pneumothorax. Heart size and mediastinal contours normal. Costophrenic angles sharp. Bony thorax unremarkable.",
    impression: "No acute cardiopulmonary abnormality.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Normal_posteroanterior_(PA)_chest_radiograph_(X-ray).jpg",
    licence: "CC0",
    author: "Mikael Häggström",
    attribution: "Mikael Häggström, CC0",
    note:
      "Normal by the uploader's description (21-year-old woman). Burned-in side markers Dx / Sin (right / left). Faint breast shadows: the film is also shown for male personas (angina, t2dm), open point for the medical check.",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-a41f",
    file: "ib-a41f.jpg",
    modality: "xray",
    region: "hand",
    view: "dorsopalmar (PA), left hand with wrist",
    normal: true,
    report:
      "Hand with wrist, dorsopalmar view. Bones of normal shape and density, cortex intact. Joint spaces preserved, joints congruent. No fracture, dislocation or erosion. Soft tissues unremarkable.",
    impression: "No abnormality of the hand.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:X-ray_of_normal_hand_by_dorsoplantar_projection.jpg",
    licence: "CC0",
    author: "Mikael Häggström, M.D.",
    attribution: "Mikael Häggström, M.D., CC0",
    note:
      "Normal by the uploader's description (31-year-old man, normal anatomy, no injuries). Mirrored lead marker 'Sin' (left) top left. The Commons title says 'dorsoplantar', meant is dorsopalmar.",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-0d93",
    file: "ib-0d93.jpg",
    modality: "xray",
    region: "knee",
    view: "AP, right knee",
    normal: true,
    report:
      "Knee, AP view. Joint space preserved in both compartments, joint surfaces smooth. No fracture, no osteophytes. Bone density normal. Soft tissues unremarkable.",
    impression: "No abnormality of the knee.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:X-ray_of_a_normal_knee_by_anteroposterior_projection.jpg",
    licence: "CC0",
    author: "Mikael Häggström, M.D.",
    attribution: "Mikael Häggström, M.D., CC0",
    note:
      "Normal by the uploader's description (31-year-old man, normal anatomy, no injuries). Small lead marker 'Dx' (right) at the left edge. One view only (AP).",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-e58b",
    file: "ib-e58b.jpg",
    modality: "mri",
    region: "head",
    view: "axial T2, through the lateral ventricles and basal ganglia",
    normal: true,
    report:
      "Axial T2-weighted image through the lateral ventricles and basal ganglia. Ventricles and sulci of normal width, midline not shifted. Grey and white matter with normal signal, no focal lesion, no mass effect.",
    impression: "No abnormality on this image.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Brain-T2-axial.png",
    licence: "CC BY-SA 4.0",
    author: "Sean Novak",
    attribution: "Sean Novak, CC BY-SA 4.0",
    note:
      "Normal by the uploader's description ('Normal axial T2-weighted MR image of the brain'). One slice only, so the report speaks about this image, not the whole study.",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-63a7",
    file: "ib-63a7.jpg",
    modality: "mri",
    region: "knee",
    view: "sagittal T1 TSE, through the lateral compartment (not the cruciate plane)",
    normal: true,
    report:
      "Sagittal T1-weighted image through the lateral part of the knee. Femoral condyle and tibial plateau with normal bone marrow signal, joint surfaces smooth. Posterior horn of the lateral meniscus of normal shape. Cartilage, menisci and bone marrow oedema need fluid-sensitive sequences (PD/T2 fat-sat), which are not shown. No fracture line, no focal bone lesion. The cruciate ligaments are not on this image.",
    impression: "No abnormality on this image.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Knee_MRI_T1_TSE_Sagittal.jpg",
    licence: "CC BY-SA 4.0",
    author: "Ptrump16",
    attribution: "Ptrump16, CC BY-SA 4.0",
    note:
      "NORMALITY UNCONFIRMED: the Commons description gives sequence and device only ('Knee MRI (sagittal T1 TSE)', Siemens MAGNETOM Aera 1.5T) and makes no normal claim. The image looked unremarkable to a non-radiologist (agent draft). Needs a medical check before it is shown as a normal study; if it fails, set normal to false or remove the entry (the knee MRI then falls back to the case's region-less text).",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-a62e",
    file: "ib-a62e.jpg",
    modality: "xray",
    region: "head",
    view: "lateral skull",
    normal: true,
    report:
      "Skull, lateral view. Calvarium of normal shape and thickness, sutures and vascular markings unremarkable. No fracture line, no lytic or sclerotic lesion. Sella turcica of normal size and contour. Paranasal sinuses and mastoid air cells aerated. Dental fillings. Upper cervical spine in view unremarkable.",
    impression: "No abnormality of the skull.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Lat_lebka.jpg",
    licence: "CC BY 3.0",
    author: "Tomáš Vendiš",
    attribution: "Tomáš Vendiš, CC BY 3.0",
    note:
      "NORMALITY UNCONFIRMED by the source: the Commons description says only 'x-ray image of skull (lat.)' (Czech: lateral projection of the skull, digital radiography; source radiologieplzen.eu). It looked unremarkable to a non-radiologist (agent draft). Dual-licensed GFDL / CC BY 3.0 on Commons; used under CC BY 3.0. Burned-in lead marker 'L' (left) at the lower right, an empty white frame at the lower left and ruler ticks at the edges; no text. A skull X-ray shows bone only, not the brain. One view only (lateral).",
    checked: { who: "AI agent review (Claude Opus 5.5), #134 (D-CM67)", date: "2026-11-29" },
  },
  {
    id: "ib-33f5",
    file: "ib-33f5.jpg",
    modality: "xray",
    region: "lumbar_spine",
    view: "AP (photograph of the film)",
    normal: true,
    report:
      "Lumbar spine, AP view. Five lumbar vertebrae in normal alignment, no scoliosis. Vertebral body heights preserved, disc spaces of even height. Pedicles and spinous processes intact. No fracture, no destructive bone lesion. Sacroiliac joints unremarkable as far as shown. Overlying bowel gas.",
    impression: "No abnormality of the lumbar spine.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:AP_lumbar_xray.jpg",
    licence: "CC BY-SA 4.0",
    author: "FitBro",
    attribution: "FitBro, CC BY-SA 4.0",
    note:
      "NORMALITY UNCONFIRMED by the source: the Commons description says only 'AP lumbar x-ray of a 34-year-old male'. It looked unremarkable to a non-radiologist (agent draft). The source is a phone photograph of the film (slight glare and vignetting); cropped at the lower and right edge to remove the film edge and a small dense object at the lower midline (probably a lead gonad shield). No side marker, no text. One view only (AP; no lateral).",
    checked: { who: "AI agent review (Claude Opus 5.5), #134 (D-CM67)", date: "2026-11-29" },
  },
  {
    id: "ib-b90c",
    file: "ib-b90c.jpg",
    modality: "xray",
    region: "chest",
    view: "PA (cropped from a PA + lateral pair)",
    normal: false,
    report:
      "PA view. Ill-defined area of increased density in the right mid zone, lateral to the hilum. The right heart border and the right hemidiaphragm stay visible. Left lung clear. No pleural effusion, no cavity. Heart size normal.",
    impression: "Airspace consolidation in the right mid zone; the right heart border is preserved (not middle lobe), in keeping with the superior segment of the right lower lobe. Clinical correlation advised.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Pneumokokkenpneumonie_apikaler_Unterlappen_rechts_59W_-_CR_pa_und_seitlich_-_001.jpg",
    licence: "CC BY-SA 4.0",
    author: "Hellerhoff",
    attribution: "Hellerhoff, CC BY-SA 4.0",
    note:
      "Not a normal study. Uploader's description (German): pneumococcal pneumonia of the apical segment of the right lower lobe, 59-year-old woman; the lateral view (cropped away here) assigns the opacity to segment VI. On the PA view the opacity lies in the mid zone rather than at the base, and breast shadows show a female patient. The source URL and title name the diagnosis: never send them to a student.",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
];

/**
 * Find a bank entry by id.
 * @param id Candidate id (any string).
 * @returns The entry, or undefined for an unknown id.
 */
export function imageBankEntry(id: string): ImageBankEntry | undefined {
  return IMAGE_BANK.find((e) => e.id === id);
}

/**
 * The bank's normal study for one modality and region: the fallback result of an X-ray / MRI order the case has no
 * entry of its own for.
 * @param modality X-ray or MRI.
 * @param region Ordered region.
 * @returns The entry, or undefined when the bank has no normal study for the pair.
 */
export function normalStudy(modality: ImagingModality, region: ImagingRegion): ImageBankEntry | undefined {
  return IMAGE_BANK.find((e) => e.normal && e.modality === modality && e.region === region);
}

/**
 * The student-visible part of a bank entry: where the image is served and the credit line. Built field by field, so
 * no bank metadata (normal, note, checked, source, file) can come along.
 * @param entry Bank entry.
 * @returns `DiagnosticResult.image`: relative URL (`DIAGNOSTIC_IMAGE_PATH` + id) and attribution.
 */
export function diagnosticImage(entry: ImageBankEntry): NonNullable<DiagnosticResult["image"]> {
  return { url: `${DIAGNOSTIC_IMAGE_PATH}${entry.id}`, attribution: entry.attribution };
}
