/**
 * Image bank for X-ray / MRI results (#133 / #134, D-LM4 accepted as D-CM53): a typed table of real, licensed images
 * with the report that was written from each image. The files live in `cases/images/<id>.<ext>` and are served by
 * the server (`GET /api/diagnostic-images/:id`, CONTRACTS §4); they are never part of the web bundle.
 *
 * A table instead of sidecar files keeps `lookupDiagnostic` pure and synchronous; server and agent need no loader.
 * Rules (tested in `test/diagnostics/imageBank.test.ts`): real images only (no AI-generated ones), licence recorded
 * per file (public domain, CC0, CC BY, CC BY-SA), at most 400 kB each, opaque ids, and `checked: null` until a human
 * with medical background has looked at image and report (since D-CM67: an AI agent review). Since #194 (D-LM7) a
 * film that visibly shows one sex is only shown to a persona of that sex (`sex`, `counterpart`, `forPatientSex`). Sources and changes per file: `cases/images/CREDITS.md`.
 *
 * Only `report`, `impression` and `diagnosticImage()` (URL + attribution) ever reach a student; every other field is
 * tutor / maintenance data.
 */
import { DIAGNOSTIC_IMAGE_PATH } from "@vip/shared";
import type { DiagnosticResult, ImagingModality, ImagingRegion, Sex } from "@vip/shared";

/** The sex a film visibly shows (breast shadows on a chest film), #194 / D-LM7. */
export type FilmSex = "female" | "male";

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
  /**
   * The sex the film visibly shows (e.g. breast shadows on a chest film); absent = not visible on the film. A film
   * that shows the other sex than the patient's is never shown: its `counterpart` is shown instead, or no image
   * (#194, D-LM7, `forPatientSex`).
   */
  sex?: FilmSex;
  /**
   * Id of the entry that shows the same study (modality, region, normal) for the other sex; set on both entries. Its
   * own report and impression go with it.
   */
  counterpart?: string;
  /** Who looked at image + report, and when (YYYY-MM-DD); null = not checked yet (D-LM4). */
  checked: { who: string; date: string } | null;
}

/** Shape of a bank id; the server checks a requested id against it before the table lookup. */
export const IMAGE_BANK_ID_RE = /^ib-[0-9a-f]{4,8}$/;

/**
 * The bank. Order has one meaning only (#194): of a normal pair with `sex`, the first one is what a persona of unknown
 * or intersex sex gets (`normalStudy`); today that is the female film ib-7c2e, as before the sex rule.
 */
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
    sex: "female",
    counterpart: "ib-0fe9",
    note:
      "Normal by the uploader's description (21-year-old woman). Burned-in side markers Dx / Sin (right / left). Faint breast shadows: male personas get the counterpart ib-0fe9 (#194).",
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
    sex: "female",
    note:
      "Not a normal study. Uploader's description (German): pneumococcal pneumonia of the apical segment of the right lower lobe, 59-year-old woman; the lateral view (cropped away here) assigns the opacity to segment VI. On the PA view the opacity lies in the mid zone rather than at the base, and breast shadows show a female patient: no counterpart, so a male persona gets the report without an image (#194). The source URL and title name the diagnosis: never send them to a student.",
    checked: { who: "AI agent review (Claude Opus 5.5), #165 (D-CM67)", date: "2026-11-28" },
  },
  {
    id: "ib-0fe9",
    file: "ib-0fe9.jpg",
    modality: "xray",
    region: "chest",
    view: "PA",
    normal: true,
    report:
      "PA view. Lungs clear, no consolidation, pleural effusion or pneumothorax. Heart size and mediastinal contours normal. Costophrenic angles sharp. Bony thorax unremarkable.",
    impression: "No acute cardiopulmonary abnormality.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Chest_Xray_PA_3-8-2010.png",
    licence: "CC0",
    author: "Stillwaterising",
    attribution: "Stillwaterising, CC0",
    sex: "male",
    counterpart: "ib-7c2e",
    note:
      "NORMALITY AND SEX NOT STATED by the uploader (description 'Chest X-ray PA' only). No breast shadows, lungs clear, heart and costophrenic angles normal to a non-radiologist (agent draft). Lead marker 'L' with technologist initials 'ETB' top right; no patient data. Shown instead of ib-7c2e to male personas (#194).",
    checked: { who: "AI agent review (Claude Opus 5.5), #194 (D-CM67)", date: "2026-11-29" },
  },
  {
    id: "ib-c4d2",
    file: "ib-c4d2.jpg",
    modality: "xray",
    region: "knee",
    view: "AP standing, right knee (cropped from a bilateral film)",
    normal: false,
    report:
      "Right knee, AP view. Joint space narrowed medially, lateral joint space relatively preserved. Marginal osteophytes, most prominent at the medial femoral condyle and medial tibial plateau; peaked tibial spines. Subchondral sclerosis medially. No fracture.",
    impression: "Degenerative changes of the knee, mainly in the medial compartment.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Varus_Knee_Osteoarthritis_Xray.jpg",
    licence: "CC BY-SA 4.0",
    author: "NP2025",
    attribution: "NP2025, CC BY-SA 4.0",
    note:
      "Case image of t2dm (F-knee, red herring: right knee pain on stairs for years). Uploader's description: 'Bilateral joint space narrowing and osteophytes in varus knees with osteoarthritis'. Cropped to the knee on the image's left, which is the right knee by the usual AP convention (fibula lateral); no side marker on the film. Photo of a printed film (blue tint, fine scan lines), converted to greyscale. Moderate degenerative change (agent reading); chronic, no acute findings.",
    checked: { who: "AI agent review (Claude Opus 5.5), #194 (D-CM67)", date: "2026-11-29" },
  },
  {
    id: "ib-58c7",
    file: "ib-58c7.jpg",
    modality: "mri",
    region: "knee",
    view: "coronal, sequence not stated",
    normal: false,
    report:
      "Right knee, single coronal image, image quality limited by post-processing. Joint cartilage thinned and irregular, most marked in the medial compartment; the joint line is uneven. No fracture line, no focal bone lesion. Menisci and ligaments cannot be assessed on this single image.",
    impression: "Cartilage thinning, mainly in the medial compartment (degenerative pattern).",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Gonarthrose-Knorpelaufbrauch.jpg",
    licence: "CC BY-SA 3.0",
    author: "Scuba-limp",
    attribution: "Scuba-limp, CC BY-SA 3.0",
    note:
      "Case image of t2dm (F-knee). Uploader's description (German): 'Gonarthrose, medialer Aufbrauch des Knorpels' (knee osteoarthritis, medial cartilage wear). No side marker: which side is medial is the uploader's statement, not visible. Strongly post-processed look. Cropped to the knee: the scout-view inset (bottom right) and the viewer icons are removed.",
    checked: { who: "AI agent review (Claude Opus 5.5), #194 (D-CM67)", date: "2026-11-29" },
  },
  {
    id: "ib-0439",
    file: "ib-0439.jpg",
    modality: "mri",
    region: "hand",
    view: "axial, through the metacarpal shafts (sequence not stated)",
    normal: true,
    report:
      "Single axial image through the metacarpal shafts. Cortices intact, no marrow lesion visible. Flexor tendons of normal calibre, intrinsic muscles unremarkable. No mass, no fluid collection. Wrist and finger joints are not included.",
    impression: "No abnormality on this image.",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Wrist_MRI_T1FSE_PDfrFSE_STIR_05.jpg",
    licence: "CC BY-SA 3.0",
    author: "Nevit Dilmen",
    attribution: "Nevit Dilmen, CC BY-SA 3.0",
    note:
      "NORMALITY UNCONFIRMED: the uploader's description is 'Wrist MRI' (series T1 FSE, PD fr FSE, STIR); slice 05 of the series. Looked unremarkable to a non-radiologist (agent draft). Small (390 x 280 px crop). Commons has no coronal slice of this series and no normal chest MRI was found in the time box (D-LM4): MRI chest stays report only.",
    checked: { who: "AI agent review (Claude Opus 5.5), #194 (D-CM67)", date: "2026-11-29" },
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
 * The film to show a patient of one sex (#194, D-LM7): the entry itself when the film shows no sex, the same sex or
 * the patient's sex is unknown; else its `counterpart` when that shows the patient's sex and the same study; else
 * none (the report is shown without an image).
 * @param entry Bank entry the case or the fallback picked.
 * @param patientSex The persona's sex; undefined or "intersex" = no choice by sex.
 * @returns The entry to show, or undefined for no image.
 */
export function forPatientSex(entry: ImageBankEntry, patientSex: Sex | undefined): ImageBankEntry | undefined {
  if (entry.sex === undefined || (patientSex !== "female" && patientSex !== "male") || entry.sex === patientSex) return entry;
  const other = entry.counterpart === undefined ? undefined : imageBankEntry(entry.counterpart);
  const fits = other !== undefined && other.sex === patientSex && other.modality === entry.modality && other.region === entry.region && other.normal === entry.normal;
  return fits ? other : undefined;
}

/**
 * The bank's normal study for one modality and region: the fallback result of an X-ray / MRI order the case has no
 * entry of its own for. Since #194 at most one per (modality, region, sex): the film of the patient's sex, or one
 * that shows no sex.
 * @param modality X-ray or MRI.
 * @param region Ordered region.
 * @param patientSex The persona's sex; undefined or "intersex" = the first normal study of the pair.
 * @returns The entry, or undefined when the bank has no normal study for the pair that fits the patient's sex.
 */
export function normalStudy(modality: ImagingModality, region: ImagingRegion, patientSex?: Sex): ImageBankEntry | undefined {
  const first = IMAGE_BANK.find((e) => e.normal && e.modality === modality && e.region === region);
  return first === undefined ? undefined : forPatientSex(first, patientSex);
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
