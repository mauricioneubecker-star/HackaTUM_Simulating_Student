/**
 * LLM persona enrichment (#128 part C): a NON-medical biography, family, hobbies and speech style consistent with the
 * dataset row. The LLM never chooses demographics (B8) and never writes medical content (B7, purity lint + repair).
 * The LLM is injected (`JsonLlm`), so tests use a fake and the spike stays free; a cached/real client is wired later.
 */
import { z } from "zod";
import { demographicsLine } from "../../../../packages/engine/src/brain/demographics.js";
import type { MvpPerson } from "@vip/shared";
import type { NemotronRow, SampledOcean } from "./sample.js";
import { purityLint, type PurityFinding } from "./purity.js";

/** Version of the enrichment prompt; part of the cache key and the lock file. */
export const ENRICH_PROMPT_VERSION = "persona-enrich@2";

/** Zod schema of the enrichment (all fields required and nullable-free so it is valid for strict Structured Outputs). */
export const EnrichmentSchema = z.object({
  biography: z.string().min(40).max(900),
  yearsInCurrentJob: z.number().int().min(0).max(60),
  children: z.array(z.object({
    firstName: z.string().min(1).max(40),
    age: z.number().int().min(0).max(80),
    livesWithPerson: z.boolean(),
  })).max(6),
  partnerLivesWithPerson: z.boolean(),
  family: z.string().max(500),
  hobbies: z.array(z.string().max(80)).min(1).max(6),
  speechStyle: z.string().min(10).max(300),
});

/** Parsed enrichment. */
export type Enrichment = z.infer<typeof EnrichmentSchema>;

/** Minimal JSON-returning LLM port (injected; the real one adds model pin, seed and hash-keyed cache). */
export interface JsonLlm {
  /**
   * Request one JSON object.
   * @param req System/user prompt, schema name and JSON Schema (for Structured Outputs).
   * @returns The raw parsed JSON value.
   */
  json(req: { system: string; user: string; schemaName: string; jsonSchema: object }): Promise<unknown>;
}

/**
 * Map a dataset row to the English life-context line (reuses the engine's demographics helper).
 * @param row Dataset row.
 * @returns The line, or "" if none.
 */
export function rowContext(row: NemotronRow): string {
  const person = {
    name: "", age: row.age, sex: row.sex === "Weiblich" ? "female" : "male", biography: "",
    maritalStatus: row.marital_status, householdType: row.household_type, housingTenure: row.housing_tenure,
    education: row.education_level, employmentStatus: row.employment_status, jobPosition: row.job_position,
    migrationBackground: row.migration_background, region: row.bundesland,
  } as unknown as MvpPerson;
  return demographicsLine(person) ?? "";
}

/**
 * Build the versioned enrichment prompt. OCEAN is given as a hint for speech style only.
 * @param row Dataset row (facts are fixed, not to be changed).
 * @param ocean Independently sampled OCEAN T-scores.
 * @param name The person's full name, drawn in code (#146); the LLM must not change it.
 * @param findings Purity findings of the previous attempt (repair round), if any.
 * @returns System and user prompt.
 */
export function buildEnrichPrompt(row: NemotronRow, ocean: SampledOcean, name: string, findings: PurityFinding[] = []): { system: string; user: string } {
  const system = [
    `You write fictional everyday-life backstories for a simulated person (prompt ${ENRICH_PROMPT_VERSION}). Write in English.`,
    "Hard rules: use ONLY the fixed facts given; never change age, sex, household, region or occupation.",
    "Write NOTHING medical: no symptoms, illnesses, diagnoses, medicines, doctors' visits, lab values or health worries.",
    "Everything must be plausible for the age, household and occupation (job tenure and children's ages must fit the age).",
    "A child counted as livesWithPerson=false must not be described as living in the household, and vice versa.",
    "Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    `Fixed facts: name ${name} (given by us, do not invent or change it), ${row.age}-year-old ${row.sex === "Weiblich" ? "woman" : "man"}, occupation (German) "${row.occupation}", industry "${row.industry}", ${rowContext(row)}`,
    `Household type (dataset, German): ${row.household_type}; marital status: ${row.marital_status}; district: ${row.kreis}.`,
    `Personality hint for the speech style only (T-scores, 50 = average): O${ocean.O} C${ocean.C} E${ocean.E} A${ocean.A} N${ocean.N}.`,
    findings.length ? `Your previous answer was rejected. Remove all of this: ${findings.map((f) => `"${f.match}" (${f.field})`).join(", ")}.` : "",
  ].filter(Boolean).join("\n");
  return { system, user };
}

/** Result of an enrichment run. */
export interface EnrichResult { ok: boolean; enrichment?: Enrichment; findings: PurityFinding[]; attempts: number; schemaErrors?: string[] }

/**
 * Enrich a persona with up to `maxRepairs` repair rounds on schema or purity failure.
 * @param llm Injected JSON LLM.
 * @param row Dataset row.
 * @param ocean Sampled OCEAN.
 * @param name Full name drawn in code (#146).
 * @param maxRepairs Extra attempts after the first (default 2).
 * @returns The first enrichment that parses and is pure, else the last failure.
 */
export async function enrichPersona(llm: JsonLlm, row: NemotronRow, ocean: SampledOcean, name: string, maxRepairs = 2): Promise<EnrichResult> {
  const jsonSchema = z.toJSONSchema(EnrichmentSchema);
  let findings: PurityFinding[] = [];
  let schemaErrors: string[] | undefined;
  for (let attempt = 1; attempt <= maxRepairs + 1; attempt++) {
    const { system, user } = buildEnrichPrompt(row, ocean, name, findings);
    const raw = await llm.json({ system, user, schemaName: "persona_enrichment", jsonSchema });
    const parsed = EnrichmentSchema.safeParse(raw);
    if (!parsed.success) {
      schemaErrors = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
      continue;
    }
    schemaErrors = undefined;
    findings = purityLint(parsed.data);
    if (findings.length === 0) return { ok: true, enrichment: parsed.data, findings, attempts: attempt };
  }
  return { ok: false, findings, attempts: maxRepairs + 1, schemaErrors };
}
