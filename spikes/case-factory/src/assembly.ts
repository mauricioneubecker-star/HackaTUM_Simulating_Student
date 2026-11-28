/**
 * Author-written assembly data of one disease (scenario text, trigger vocabulary per symptom, extra facts with numbers,
 * exam findings, labs). Everything numeric that the module does not carry lives here, so no number of the case file is
 * ever LLM-chosen (#125 B3). Loaded and validated with zod; hashed into the lock.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { COMM_CRITERIA, OBJECTIVE_KINDS, type MvpFact } from "@vip/shared";
import { rowSubstream } from "./persona/prng.js";

/** Assembly versions. `assembly@1` = the committed behaviour (replay cache); `assembly@2` = #150 fixes (needs a paid regenerate). */
export const ASSEMBLY_VERSIONS = ["assembly@1", "assembly@2"] as const;
/** One of {@link ASSEMBLY_VERSIONS}. */
export type AssemblyVersion = (typeof ASSEMBLY_VERSIONS)[number];
/** Default version: unchanged behaviour, so the committed cache keeps replaying until a paid regenerate is approved. */
export const DEFAULT_ASSEMBLY_VERSION: AssemblyVersion = "assembly@2"; // #150: default since the paid regenerate of 2026-11-28 23:10

/** One author-written extra fact (numbers filled from the exposures). */
const ExtraFactSchema = z.object({
  id: z.string(),
  category: z.string(),
  relevance: z.enum(["key", "risk_factor", "background", "red_herring"]),
  truth: z.string(),
  lay: z.string(),
  vague: z.string().optional(),
  reveal: z.string(),
  triggers: z.array(z.string()),
  keywords: z.array(z.string()).optional(),
  /** The lie rule may pick this fact (`binding/lie.ts`, #148); the drafter only words the lie. */
  lieAllowed: z.boolean().optional(),
  /** Topic of the fact; the lie is resolved by `follow_up:<lieTopic>`. */
  lieTopic: z.string().optional(),
});

/** Smoking exposure of `assembly@2` (#150): seeded start age and, for older personas, a quit date. */
export const SmokingV2Schema = z.object({
  packsPerDay: z.number().positive(),
  maxYears: z.number().int().positive(),
  /** Start age is drawn uniformly from [min, max] (seeded per (seed, row)). */
  startAge: z.object({ min: z.number().int().positive(), max: z.number().int().positive() }),
  /** Personas aged `fromAge` or more quit smoking between `minYearsAgo` and `maxYearsAgo` years ago (seeded). */
  quit: z.object({ fromAge: z.number().int().positive(), minYearsAgo: z.number().int().positive(), maxYearsAgo: z.number().int().positive() }).optional(),
});

/** A structured learning objective (CONTRACTS §1 0.3.5, #140); ids are checked by the case validator. */
const LearningObjectiveSchema = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.enum(OBJECTIVE_KINDS),
  evidence: z.object({
    facts: z.array(z.string()).optional(),
    ice: z.array(z.string()).optional(),
    negatives: z.array(z.string()).optional(),
    comm: z.array(z.enum(COMM_CRITERIA)).optional(),
  }).strict(),
  cites: z.array(z.string()).optional(),
}).strict();

/** Zod schema of `registry/diseases/<name>.assembly.json`. */
export const AssemblySchema = z.object({
  schema: z.literal("case-factory-assembly/0.1"),
  disease: z.string(),
  note: z.string().optional(),
  scenario: z.object({
    setting: z.enum(["GP", "ED", "hospital"]),
    task: z.enum(["history_taking", "breaking_bad_news"]),
    doorNote: z.string(),
    chiefComplaint: z.string(),
    /**
     * Plain strings, or (since #161) structured objectives as in CONTRACTS §1 0.3.5 (#140): their evidence ids pass
     * into the case unchanged and are checked by `validateCase` (R13), so the debrief groups by them and the
     * `report --trace` shows objective -> fact -> checklist.
     */
    learningObjectives: z.array(z.union([z.string(), LearningObjectiveSchema])),
  }),
  /**
   * Exposure parameters, applied RELATIVE to the persona's age (code, not LLM): smoking years = min(maxYears, age - earliestStartAge),
   * hypertension years ago = min(maxYearsAgo, age - earliestOnsetAge). Fact texts reference them as `{smoking.years}`,
   * `{smoking.packYears}` and `{hypertension.yearsAgo}`; the same numbers feed the timeline constraints.
   */
  exposures: z.object({
    smoking: z.object({ packsPerDay: z.number().positive(), maxYears: z.number().int().positive(), earliestStartAge: z.number().int().positive() }).optional(),
    hypertension: z.object({ maxYearsAgo: z.number().int().positive(), earliestOnsetAge: z.number().int().positive() }).optional(),
  }).optional(),
  /** Set by {@link applyAssemblyV2} only (never in the JSON file): the `assembly@2` smoking exposure. */
  smokingV2: SmokingV2Schema.optional(),
  /** Set by {@link applyAssemblyV2} only: extra pertinent-negative texts of the case file. */
  extraPertinentNegatives: z.array(z.string()).optional(),
  referencePathRef: z.string(),
  symptomFacts: z.record(z.string(), z.object({
    triggers: z.array(z.string()),
    keywords: z.array(z.string()).optional(),
    body: z.object({ region: z.string(), felt: z.string() }).optional(),
  })),
  extraFacts: z.array(ExtraFactSchema),
  conditions: z.array(z.object({ id: z.string(), label: z.string(), role: z.string() })),
  exam: z.array(z.record(z.string(), z.unknown())),
  diagnostics: z.record(z.string(), z.unknown()),
});

/**
 * Overlay of `assembly@2` (`registry/diseases/<name>.assembly-v2.json`, #150): replaces the smoking exposure, adds or
 * replaces extra facts by id, adds pertinent negatives (from red flags the disease does not expect) and overrides module
 * constraints by id (symmetric below-threshold handling). The @1 files stay untouched so the committed lock hashes hold.
 */
export const AssemblyV2Schema = z.object({
  schema: z.literal("case-factory-assembly-v2/0.1"),
  disease: z.string(),
  note: z.string().optional(),
  smoking: SmokingV2Schema.optional(),
  extraFacts: z.array(ExtraFactSchema).default([]),
  /** Red-flag ids of the module emitted as pertinent-negative text of the case file, with the wording. */
  pertinentNegatives: z.array(z.object({ redFlag: z.string(), text: z.string() })).default([]),
  /** Module constraint overrides by id (strength/weight). */
  constraintOverrides: z.array(z.object({ id: z.string(), strength: z.enum(["hard", "warn", "weight"]), weight: z.number().positive().optional() })).default([]),
});
/** Parsed @2 overlay. */
export type AssemblyV2 = z.infer<typeof AssemblyV2Schema>;

/**
 * Load an `assembly@2` overlay file.
 * @param path Absolute path.
 * @returns Parsed overlay and raw text (lock hash).
 */
export function loadAssemblyV2(path: string): { overlay: AssemblyV2; text: string } {
  const text = readFileSync(path, "utf8");
  return { overlay: AssemblyV2Schema.parse(JSON.parse(text)), text };
}

/** Parsed assembly data. */
export type Assembly = z.infer<typeof AssemblySchema>;

/**
 * Load an assembly file.
 * @param path Absolute path of the `.assembly.json` file.
 * @returns The parsed data and the raw text (for the lock hash).
 * @throws On invalid JSON or a schema mismatch.
 */
export function loadAssembly(path: string): { assembly: Assembly; text: string } {
  const text = readFileSync(path, "utf8");
  return { assembly: AssemblySchema.parse(JSON.parse(text)), text };
}

/** Exposure numbers derived for one persona age. */
export interface DerivedExposures {
  smoking?: { startAge: number; years: number; packsPerDay: number; packYears: number; quitYearsAgo?: number };
  hypertension?: { yearsAgo: number; onsetAge: number };
}

/** Which (seed, row) the seeded exposure draws of `assembly@2` come from. */
export interface ExposureDraw {
  seed: number;
  /** Dataset row index of the persona. */
  row: number;
}

/**
 * Derive exposure numbers from the assembly parameters and the persona's age (pure).
 * `assembly@1`: smoking years = min(maxYears, age - earliestStartAge), no draw. `assembly@2` (`smokingV2` set, #150): the start age
 * is drawn from the configured range (16-18) and older personas quit some years ago; draws come from streams keyed on (seed, row).
 * @param assembly Assembly data.
 * @param age Persona age (from the dataset row).
 * @param draw Seed and row for the @2 draws (required when the assembly has `smokingV2`).
 * @returns Smoking years/start age/pack-years and hypertension onset, for the parameters the assembly defines.
 * @throws If `smokingV2` is set without `draw`.
 */
export function deriveExposures(assembly: Assembly, age: number, draw?: ExposureDraw): DerivedExposures {
  const e = assembly.exposures;
  const out: DerivedExposures = {};
  const v2 = assembly.smokingV2;
  if (v2) {
    if (!draw) throw new Error("assembly@2 smoking needs the (seed, row) draw");
    const start = rowSubstream(draw.seed, draw.row, "smoking-start");
    const quit = rowSubstream(draw.seed, draw.row, "smoking-quit");
    const startAge = Math.min(age, v2.startAge.min + start.int(v2.startAge.max - v2.startAge.min + 1));
    const quitYearsAgo = v2.quit && age >= v2.quit.fromAge ? v2.quit.minYearsAgo + quit.int(v2.quit.maxYearsAgo - v2.quit.minYearsAgo + 1) : undefined;
    const years = Math.max(0, Math.min(v2.maxYears, age - startAge - (quitYearsAgo ?? 0)));
    out.smoking = { startAge, years, packsPerDay: v2.packsPerDay, packYears: years * v2.packsPerDay, ...(quitYearsAgo !== undefined ? { quitYearsAgo } : {}) };
  } else if (e?.smoking) {
    const years = Math.max(0, Math.min(e.smoking.maxYears, age - e.smoking.earliestStartAge));
    out.smoking = { startAge: age - years, years, packsPerDay: e.smoking.packsPerDay, packYears: years * e.smoking.packsPerDay };
  }
  if (e?.hypertension) {
    const yearsAgo = Math.max(0, Math.min(e.hypertension.maxYearsAgo, age - e.hypertension.earliestOnsetAge));
    out.hypertension = { yearsAgo, onsetAge: age - yearsAgo };
  }
  return out;
}

/**
 * Substitute `{smoking.years}`-style placeholders in one text.
 * @param text Fact text.
 * @param d Derived exposures.
 * @returns Text with numbers filled in.
 * @throws If a placeholder cannot be resolved (missing exposure parameters).
 */
function fill(text: string, d: DerivedExposures): string {
  const q = d.smoking?.quitYearsAgo;
  const values: Record<string, number | string | undefined> = {
    "smoking.years": d.smoking?.years, "smoking.packYears": d.smoking?.packYears, "hypertension.yearsAgo": d.hypertension?.yearsAgo,
    // assembly@2 only: wording that depends on whether the persona quit
    "smoking.quitTruth": d.smoking ? (q !== undefined ? `, stopped ${q} years ago` : "") : undefined,
    "smoking.quitLay": d.smoking ? (q !== undefined ? `, but I gave it up ${q} years ago` : "") : undefined,
    "smoking.vague": d.smoking ? (q !== undefined ? "I used to." : "Now and then.") : undefined,
  };
  return text.replace(/\{([\w.]+)\}/g, (_m, key: string) => {
    const v = values[key];
    if (v === undefined) throw new Error(`assembly placeholder {${key}} has no exposure parameters`);
    return String(v);
  });
}

/**
 * Resolve the age-relative placeholders of the extra facts. The raw file stays hashed in the lock; the resolved copy is
 * what drafter, auditor and assembler see, so the case file and the timeline constraints use the same numbers.
 * @param assembly Assembly data as loaded.
 * @param age Persona age.
 * @param draw Seed and row (needed for `assembly@2` smoking).
 * @returns Copy with filled texts.
 */
export function resolveAssembly(assembly: Assembly, age: number, draw?: ExposureDraw): Assembly {
  const d = deriveExposures(assembly, age, draw);
  return {
    ...assembly,
    extraFacts: assembly.extraFacts.map((f) => ({
      ...f, truth: fill(f.truth, d), lay: fill(f.lay, d), ...(f.vague ? { vague: fill(f.vague, d) } : {}),
    })),
  };
}

/**
 * Apply the `assembly@2` overlay (#150) to a base assembly: smoking exposure, extra facts (replace by id, else append) and
 * extra pertinent-negative texts. Pure; the base is not modified.
 * @param base Assembly of the `.assembly.json` file.
 * @param overlay Parsed overlay.
 * @param redFlagIds Red-flag ids of the module (every overlay `redFlag` must exist).
 * @returns Assembly with `smokingV2` and `extraPertinentNegatives` set.
 * @throws If an overlay pertinent negative names an unknown red flag.
 */
export function applyAssemblyV2(base: Assembly, overlay: AssemblyV2, redFlagIds: readonly string[]): Assembly {
  for (const n of overlay.pertinentNegatives) {
    if (!redFlagIds.includes(n.redFlag)) throw new Error(`assembly@2: unknown red flag ${n.redFlag}`);
  }
  const byId = new Map(overlay.extraFacts.map((f) => [f.id, f]));
  const replaced = base.extraFacts.map((f) => byId.get(f.id) ?? f);
  const added = overlay.extraFacts.filter((f) => !base.extraFacts.some((b) => b.id === f.id));
  return {
    ...base,
    extraFacts: [...replaced, ...added],
    ...(overlay.smoking ? { smokingV2: overlay.smoking } : {}),
    extraPertinentNegatives: overlay.pertinentNegatives.map((n) => n.text),
  };
}

/** A fact the drafter may see, with what the persona may change about it. */
export interface FactView {
  fact: MvpFact;
  /** Topic a lie about this fact is resolved with (`follow_up:<topic>`); undefined = no lie allowed. */
  lieTopic?: string;
}
