/**
 * Local zod schema for a guideline-derived DiseaseModule (spike #128 part B).
 * Defined locally because part A builds the shared registry types in parallel; the integrator reconciles
 * this with #125 section 2.3 (`DiseaseModule`). Every item cites excerpt ids (`E01`...) from
 * `guidelines/*.excerpts.md`. Numbers may only appear in the numeric fields listed in
 * {@link ALLOWED_NUMBER_PATHS} (enforced by `validate.ts`).
 */
import { z } from "zod";

/** Excerpt id, e.g. `E07`. */
export const CiteId = z.string().regex(/^E\d{2}$/);
/** Non-empty list of excerpt ids supporting an item. */
export const Cites = z.array(CiteId).min(1);

/** Item id, e.g. `S-exertional-pressure`: upper-case prefix, kebab-case body. */
const ItemId = z.string().regex(/^[A-Z]{1,3}-[a-z0-9-]+$/);

/** How a symptom is first disclosed in the interview (matches the case-file `reveal` vocabulary). */
export const Disclosure = z.enum(["spontaneous", "open_question", "specific_question", "follow_up"]);
/** Relevance of a symptom for the diagnosis. */
export const Relevance = z.enum(["key", "risk_factor", "background", "red_herring"]);

/** A symptom with truth (clinician wording), lay wording and the disclosure stage. */
export const Symptom = z.strictObject({
  id: ItemId,
  category: z.enum([
    "symptom.character",
    "symptom.trigger",
    "symptom.relief",
    "symptom.radiation",
    "symptom.onset",
    "symptom.associated",
  ]),
  relevance: Relevance,
  truth: z.string().min(1),
  lay: z.string().min(1),
  disclosure: Disclosure,
  askToReveal: z.string().min(1),
  cites: Cites,
});

/** A symptom or finding the patient should NOT have (differential-driven). */
export const PertinentNegative = z.strictObject({
  id: ItemId,
  text: z.string().min(1),
  rulesOut: z.array(ItemId).min(1),
  cites: Cites,
});

/** A risk factor with a qualitative direction/strength (no invented numbers). */
export const RiskFactor = z.strictObject({
  id: ItemId,
  label: z.string().min(1),
  kind: z.enum(["exposure", "history", "family_history", "demographic"]),
  direction: z.enum(["raises", "lowers"]),
  strength: z.enum(["weak", "moderate", "strong"]),
  note: z.string().min(1),
  cites: Cites,
});

/**
 * Age/sex constraint. `strength` follows #125 (hard rejects, warn flags, weight only biases sampling).
 * `weight` is a sampling multiplier; `weightBasis` says whether the guideline or the author chose it.
 */
export const Constraint = z.strictObject({
  id: ItemId,
  label: z.string().min(1),
  sex: z.enum(["male", "female"]).optional(),
  ageMin: z.number().int().min(0).max(120).optional(),
  ageMax: z.number().int().min(0).max(120).optional(),
  strength: z.enum(["hard", "warn", "weight"]),
  weight: z.number().positive().max(10).optional(),
  weightBasis: z.enum(["guideline", "author_judgement"]),
  reason: z.string().min(1),
  cites: Cites,
});

/** A red flag: a feature that, if present, means this is not (only) stable disease. */
export const RedFlag = z.strictObject({
  id: ItemId,
  text: z.string().min(1),
  implication: z.enum(["urgent_admission", "urgent_referral", "reconsider_diagnosis"]),
  expectedInThisDisease: z.boolean(),
  cites: Cites,
});

/** A differential diagnosis with its distinguishing features and optional guideline share. */
export const Differential = z.strictObject({
  id: ItemId,
  label: z.string().min(1),
  distinguishing: z.string().min(1),
  shareMinPct: z.number().min(0).max(100).optional(),
  shareMaxPct: z.number().min(0).max(100).optional(),
  cites: Cites,
});

/** One criterion of a clinical score (e.g. Marburg Heart Score); points copied from the guideline. */
export const ScoreItem = z.strictObject({
  id: ItemId,
  criterion: z.string().min(1),
  points: z.number().int().min(0).max(5),
  cites: Cites,
});

/** A score band with its approximate disease probability (copied from the guideline). */
export const ScoreBand = z.strictObject({
  id: ItemId,
  label: z.string().min(1),
  minPoints: z.number().int().min(0),
  maxPoints: z.number().int().min(0),
  approxPct: z.number().min(0).max(100),
  cites: Cites,
});

/** Where the excerpts come from. */
export const Source = z.strictObject({
  title: z.string().min(1),
  awmfRegisterNo: z.string().min(1),
  version: z.string().min(1),
  url: z.url(),
  excerptFile: z.string().min(1),
});

/** The disease module drafted from guideline excerpts. */
export const DiseaseModule = z.strictObject({
  schema: z.literal("case-factory-disease/0.1"),
  id: z.string().regex(/^disease:[a-z0-9-]+$/),
  label: z.string().min(1),
  setting: z.enum(["GP", "ED", "hospital"]),
  llmDrafted: z.boolean(),
  review: z.enum(["unreviewed", "audited", "reviewed"]),
  drafter: z.strictObject({ model: z.string().min(1), promptVersion: z.string().min(1) }).nullable(),
  source: Source,
  symptoms: z.array(Symptom).min(1),
  pertinentNegatives: z.array(PertinentNegative).min(1),
  riskFactors: z.array(RiskFactor).min(1),
  constraints: z.array(Constraint).min(1),
  redFlags: z.array(RedFlag).min(1),
  differential: z.array(Differential).min(1),
  scoreItems: z.array(ScoreItem),
  scoreBands: z.array(ScoreBand),
});

export type DiseaseModuleT = z.infer<typeof DiseaseModule>;

/**
 * JSON paths (array indices replaced by `*`) where a JSON number is allowed. Everything else must be
 * a string without digits, or a non-numeric value: numbers (ages, doses, durations, labs) never come
 * from the LLM except those copied from the guideline into these fields.
 */
export const ALLOWED_NUMBER_PATHS: readonly string[] = [
  "constraints.*.ageMin",
  "constraints.*.ageMax",
  "constraints.*.weight",
  "differential.*.shareMinPct",
  "differential.*.shareMaxPct",
  "scoreItems.*.points",
  "scoreBands.*.minPoints",
  "scoreBands.*.maxPoints",
  "scoreBands.*.approxPct",
];

/** Object keys whose string values may contain digits (identifiers and citations, not clinical text). */
export const DIGIT_EXEMPT_KEYS: readonly string[] = ["id", "cites", "schema", "source", "url", "version", "awmfRegisterNo", "rulesOut", "excerptFile", "promptVersion", "model"];
