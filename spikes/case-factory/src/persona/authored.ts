/**
 * Authored persona as pipeline input (#208, D-CM93): the case factory normally builds the person from a dataset row; here the
 * person comes from an authored case persona and stays exactly as written (name, age, sex, biography, demographics,
 * personality, voice). Only the disease-specific part (binding, facts) is produced. No LLM is needed for the persona stage.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MvpPersona } from "@vip/shared";
import { fnv1a } from "./prng.js";

/** The authored persona plus where it comes from. */
export interface AuthoredPersonaInput {
  /** Case id the persona was authored in (e.g. `angina-stable-001`). */
  baseCaseId: string;
  persona: MvpPersona;
}

/**
 * Lower-case file-name-safe slug.
 * @param s Any text.
 * @returns Slug of `[a-z0-9-]`.
 */
export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Stand-in "row" of an authored persona: a stable number that keys the seeded streams (lie decision, smoking timeline)
 * and the lock. It is far above any dataset row index, so it never collides with one.
 * @param a Authored persona input.
 * @returns Integer in 1,000,000..1,999,999.
 */
export function authoredRow(a: Pick<AuthoredPersonaInput, "baseCaseId"> & { persona: Pick<MvpPersona, "id"> }): number {
  return 1_000_000 + (fnv1a(`${a.baseCaseId}|${a.persona.id}`) % 1_000_000);
}

/**
 * Case id of a case made from an authored persona; deliberately not `gen-<disease>-r<row>-s<seed>`, so the dataset-row
 * list of cached combinations never contains it.
 * @param a Authored persona input.
 * @param disease Disease slug.
 * @param seed Seed.
 * @returns e.g. `gen-keep-pneumonia-cap-angina-stable-001-p-downplayer-s7`.
 */
export function authoredCaseId(a: AuthoredPersonaInput, disease: string, seed: number): string {
  return `gen-keep-${slug(disease)}-${slug(a.baseCaseId)}-${slug(a.persona.id)}-s${seed}`;
}

/**
 * Authored persona for `--person` (#208, D-CM93): read from `cases/<caseId>.case.json`.
 * @param root Repo root.
 * @param person `<caseId>/<personaId>`.
 * @returns The persona input for the pipeline.
 * @throws If the case or the persona does not exist.
 */
export function loadAuthoredPerson(root: string, person: string): AuthoredPersonaInput {
  const [caseId, personaId] = person.split("/") as [string, string];
  const file = join(root, "cases", `${caseId}.case.json`);
  if (!existsSync(file)) throw new Error(`--person: no authored case ${file}`);
  const found = (JSON.parse(readFileSync(file, "utf8")) as { personas: MvpPersona[] }).personas.find((p) => p.id === personaId);
  if (!found) throw new Error(`--person: case ${caseId} has no persona ${personaId}`);
  return { baseCaseId: caseId, persona: found };
}
