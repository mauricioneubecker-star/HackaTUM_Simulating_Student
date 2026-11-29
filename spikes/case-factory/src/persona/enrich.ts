/**
 * LLM persona enrichment (#128 part C): a NON-medical biography, family, hobbies and speech style consistent with the
 * dataset row. The LLM never chooses demographics (B8) and never writes medical content (B7, purity lint + repair).
 * The LLM is injected (`JsonLlm`), so tests use a fake and the spike stays free; a cached/real client is wired later.
 */
import { z } from "zod";
import { demographicsLine } from "../../../../packages/engine/src/brain/demographics.js";
import type { MvpPerson } from "@vip/shared";
import type { NemotronRow, SampledOcean } from "./sample.js";
import { isRetired, occupationEnglish, stripInvisible } from "./occupation.js";
import { householdClaims } from "../constraints/constraints.js";
import { purityLint, type PurityFinding } from "./purity.js";

/** Version of the enrichment prompt; part of the cache key and the lock file. */
export const ENRICH_PROMPT_VERSION = "persona-enrich@2";
/**
 * Version @3 (#149, selectable, NOT the default so the committed replay cache keeps hitting): English occupation, a code-drawn
 * former occupation for retired rows, and a no-dialect/no-accent rule (personality through traits, never group markers; research 07 rec 9).
 */
export const ENRICH_PROMPT_VERSION_V3 = "persona-enrich@3";
/**
 * Version @4 (#206, selectable, NOT the default so the committed replay cache keeps hitting): like @3, but household facts
 * (partner at home, children at home) are given to the LLM as code-derived facts and its schema has no household booleans
 * ({@link EnrichmentSchemaV4}); the LLM writes only names, ages and text. Needs a paid regenerate (new cache keys).
 */
export const ENRICH_PROMPT_VERSION_V4 = "persona-enrich@4";
/** Enrichment prompt versions that can be selected. */
export type EnrichVersion = typeof ENRICH_PROMPT_VERSION | typeof ENRICH_PROMPT_VERSION_V3 | typeof ENRICH_PROMPT_VERSION_V4;
/** Extra inputs of @3 (ignored by @2). */
export interface EnrichOptions { version?: EnrichVersion; formerOccupation?: string }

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

/** Schema of @4 (#206): no household booleans; the household follows from the dataset row in code ({@link householdClaims}). */
export const EnrichmentSchemaV4 = z.object({
  biography: EnrichmentSchema.shape.biography,
  yearsInCurrentJob: EnrichmentSchema.shape.yearsInCurrentJob,
  children: z.array(z.object({
    firstName: z.string().min(1).max(40),
    age: z.number().int().min(0).max(80),
  })).max(6),
  family: EnrichmentSchema.shape.family,
  hobbies: EnrichmentSchema.shape.hobbies,
  speechStyle: EnrichmentSchema.shape.speechStyle,
});

/**
 * Schema of a prompt version.
 * @param version Enrichment prompt version.
 * @returns {@link EnrichmentSchemaV4} for @4, else {@link EnrichmentSchema}.
 */
export function enrichmentSchemaOf(version: EnrichVersion | undefined): typeof EnrichmentSchema | typeof EnrichmentSchemaV4 {
  return version === ENRICH_PROMPT_VERSION_V4 ? EnrichmentSchemaV4 : EnrichmentSchema;
}

/** Parsed enrichment (@2/@3: the LLM's household booleans are parsed but no longer used for claims, #206). */
export type Enrichment = z.infer<typeof EnrichmentSchema> | z.infer<typeof EnrichmentSchemaV4>;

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

/** @3 rule (research 07 rec 9): personality through traits, never dialect, accent or group markers. */
export const NO_DIALECT_RULE =
  "No dialect, no accent and no group markers: do not write regional dialect, foreign accent, broken grammar or stereotyped speech for any region, origin or migration background. Show personality through traits, word choice and attitude only.";

/**
 * The @3 fixed-facts line: English occupation (unmapped terms are quoted German for you to render in English), former occupation if retired.
 * @param row Dataset row.
 * @param name Full name.
 * @param former Former occupation of a retired row.
 * @returns One line.
 */
function fixedFactsV3(row: NemotronRow, name: string, former?: string): string {
  const de = stripInvisible(row.occupation).trim();
  const en = occupationEnglish(de);
  const retired = isRetired(row);
  const job = retired
    ? `retired${former ? `, formerly ${former}` : ""}`
    : en ? `occupation "${en}"` : `occupation: German term "${de}" (write it in English)`;
  const industry = retired ? "" : `, industry "${stripInvisible(row.industry).trim()}" (German dataset term, write it in English)`;
  return `Fixed facts: name ${name} (given by us, do not invent or change it), ${row.age}-year-old ${row.sex === "Weiblich" ? "woman" : "man"}, ${job}${industry}, ${rowContext(row)}`;
}

/**
 * The @4 household facts line, from the dataset row in code (#206).
 * @param row Dataset row.
 * @returns One line, or "" for a household type without rules.
 */
function householdFactsV4(row: NemotronRow): string {
  const claims = householdClaims({ householdType: row.household_type });
  const partner = claims.includes("lives-with-partner") ? "a partner lives with the person in the household (mention the partner consistently)"
    : claims.includes("no-partner-at-home") ? "no partner lives in the household (do not describe a partner at home)" : "";
  const kids = claims.includes("child-at-home") ? "at least one child lives in the household" : "no child lives in the household (any children you name live elsewhere)";
  return `Household facts (fixed by the dataset, not yours to choose): ${[partner, kids].filter(Boolean).join("; ")}.`;
}

/**
 * Build the versioned enrichment prompt. OCEAN is given as a hint for speech style only.
 * @param row Dataset row (facts are fixed, not to be changed).
 * @param ocean Independently sampled OCEAN T-scores.
 * @param name The person's full name, drawn in code (#146); the LLM must not change it.
 * @param findings Purity findings of the previous attempt (repair round), if any.
 * @param opts Version (default @2, unchanged text) and the @3 former occupation of a retired row.
 * @returns System and user prompt.
 */
export function buildEnrichPrompt(row: NemotronRow, ocean: SampledOcean, name: string, findings: PurityFinding[] = [], opts: EnrichOptions = {}): { system: string; user: string } {
  const v4 = opts.version === ENRICH_PROMPT_VERSION_V4;
  const v3 = opts.version === ENRICH_PROMPT_VERSION_V3 || v4;
  const system = [
    `You write fictional everyday-life backstories for a simulated person (prompt ${v4 ? ENRICH_PROMPT_VERSION_V4 : v3 ? ENRICH_PROMPT_VERSION_V3 : ENRICH_PROMPT_VERSION}). Write in English.`,
    "Hard rules: use ONLY the fixed facts given; never change age, sex, household, region or occupation.",
    "Write NOTHING medical: no symptoms, illnesses, diagnoses, medicines, doctors' visits, lab values or health worries.",
    "Everything must be plausible for the age, household and occupation (job tenure and children's ages must fit the age).",
    v4 ? "Describe the household exactly as the household facts say; children's ages must fit the age." : "A child counted as livesWithPerson=false must not be described as living in the household, and vice versa.",
    ...(v3 ? [NO_DIALECT_RULE, "Write every job title in English; never copy a German dataset term into your text."] : []),
    "Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    v3 ? fixedFactsV3(row, name, opts.formerOccupation) : `Fixed facts: name ${name} (given by us, do not invent or change it), ${row.age}-year-old ${row.sex === "Weiblich" ? "woman" : "man"}, occupation (German) "${row.occupation}", industry "${row.industry}", ${rowContext(row)}`,
    `Household type (dataset, German): ${row.household_type}; marital status: ${row.marital_status}; district: ${row.kreis}.`,
    v4 ? householdFactsV4(row) : "",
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
 * @param opts Prompt version and @3 inputs.
 * @returns The first enrichment that parses and is pure, else the last failure.
 */
export async function enrichPersona(llm: JsonLlm, row: NemotronRow, ocean: SampledOcean, name: string, maxRepairs = 2, opts: EnrichOptions = {}): Promise<EnrichResult> {
  const schema = enrichmentSchemaOf(opts.version);
  const jsonSchema = z.toJSONSchema(schema);
  let findings: PurityFinding[] = [];
  let schemaErrors: string[] | undefined;
  for (let attempt = 1; attempt <= maxRepairs + 1; attempt++) {
    const { system, user } = buildEnrichPrompt(row, ocean, name, findings, opts);
    const raw = await llm.json({ system, user, schemaName: "persona_enrichment", jsonSchema });
    const parsed = schema.safeParse(raw);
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
