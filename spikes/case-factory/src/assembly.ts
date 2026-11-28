/**
 * Author-written assembly data of one disease (scenario text, trigger vocabulary per symptom, extra facts with numbers,
 * exam findings, labs). Everything numeric that the module does not carry lives here, so no number of the case file is
 * ever LLM-chosen (#125 B3). Loaded and validated with zod; hashed into the lock.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { MvpFact } from "@vip/shared";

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
    learningObjectives: z.array(z.string()),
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
  referencePathRef: z.string(),
  symptomFacts: z.record(z.string(), z.object({
    triggers: z.array(z.string()),
    keywords: z.array(z.string()).optional(),
    body: z.object({ region: z.string(), felt: z.string() }).optional(),
  })),
  extraFacts: z.array(z.object({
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
  })),
  conditions: z.array(z.object({ id: z.string(), label: z.string(), role: z.string() })),
  exam: z.array(z.record(z.string(), z.unknown())),
  diagnostics: z.record(z.string(), z.unknown()),
});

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
  smoking?: { startAge: number; years: number; packsPerDay: number; packYears: number };
  hypertension?: { yearsAgo: number; onsetAge: number };
}

/**
 * Derive exposure numbers from the assembly parameters and the persona's age (pure).
 * @param assembly Assembly data.
 * @param age Persona age (from the dataset row).
 * @returns Smoking years/start age/pack-years and hypertension onset, for the parameters the assembly defines.
 */
export function deriveExposures(assembly: Assembly, age: number): DerivedExposures {
  const e = assembly.exposures;
  const out: DerivedExposures = {};
  if (e?.smoking) {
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
  const values: Record<string, number | undefined> = {
    "smoking.years": d.smoking?.years, "smoking.packYears": d.smoking?.packYears, "hypertension.yearsAgo": d.hypertension?.yearsAgo,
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
 * @returns Copy with filled texts.
 */
export function resolveAssembly(assembly: Assembly, age: number): Assembly {
  const d = deriveExposures(assembly, age);
  return {
    ...assembly,
    extraFacts: assembly.extraFacts.map((f) => ({
      ...f, truth: fill(f.truth, d), lay: fill(f.lay, d), ...(f.vague ? { vague: fill(f.vague, d) } : {}),
    })),
  };
}

/** A fact the drafter may see, with what the persona may change about it. */
export interface FactView {
  fact: MvpFact;
  /** Topic a lie about this fact is resolved with (`follow_up:<topic>`); undefined = no lie allowed. */
  lieTopic?: string;
}
