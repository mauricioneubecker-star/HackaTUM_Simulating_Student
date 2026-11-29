/**
 * Bridge between the registry disease module (part B, `disease/schema.ts`) and the constraint layer (part C):
 * evaluates the module's age/sex constraints and adds the timeline/household checks of `constraints.ts`.
 *
 * Semantics of a module constraint (sex and age bounds describe a sub-population):
 *   hard   - if the person matches the sex condition, age must lie inside [ageMin, ageMax], else the pairing is rejected;
 *   warn   - if the person falls into the sub-population, report a warning (never rejects);
 *   weight - if the person falls into the sub-population, the sampling weight is multiplied (never rejects, B4).
 */
import type { DiseaseModuleT } from "../disease/schema.js";
import { evaluateFacts } from "./constraints.js";
import type { ConstraintResult, ConstraintRow, PersonaFacts } from "./types.js";

type ModuleConstraint = DiseaseModuleT["constraints"][number];

/**
 * Human-readable age band of a module constraint.
 * @param c Module constraint.
 * @returns e.g. "women aged 65 and over".
 */
function describeBand(c: ModuleConstraint): string {
  const who = c.sex === "female" ? "women" : c.sex === "male" ? "men" : "people";
  const lo = c.ageMin, hi = c.ageMax;
  if (lo !== undefined && hi !== undefined) return `${who} aged ${lo} to ${hi}`;
  if (lo !== undefined) return `${who} aged ${lo} and over`;
  if (hi === 0) return `${who} of any age`; // an age-zero ceiling is how a module excludes a whole sex
  if (hi !== undefined) return `${who} aged ${hi} and under`;
  return who;
}

/**
 * Evaluate the module's own constraints for one dataset row.
 * @param m Disease module.
 * @param row Dataset row.
 * @returns One result per module constraint that applies to the person's sex.
 */
export function moduleConstraintResults(m: DiseaseModuleT, row: ConstraintRow): ConstraintResult[] {
  const out: ConstraintResult[] = [];
  for (const c of m.constraints) {
    if (c.sex && c.sex !== row.sex) continue;
    const inBand = (c.ageMin === undefined || row.age >= c.ageMin) && (c.ageMax === undefined || row.age <= c.ageMax);
    const base = `${m.label} module: ${describeBand(c)}, person is ${row.age}`;
    if (c.strength === "hard") out.push({ id: c.id, level: "hard", ok: inBand, reason: base });
    else if (c.strength === "warn") out.push({ id: c.id, level: "warn", ok: !inBand, reason: `${base} (${c.reason})` });
    else if (inBand) out.push({ id: c.id, level: "weight", ok: true, weight: c.weight ?? 1, reason: `${base}: sampling weight x${c.weight ?? 1} (${c.weightBasis})` });
  }
  return out;
}

/** Age range of a module for one sex: the outer hard band and the authored example case's band. */
export interface ModuleAgeScope {
  /** Hard band (intersection of the hard constraints that apply to the sex). */
  hard: { min: number; max: number };
  /** Authored example case's band (the "authored" weight constraints), if the module has one for the sex. */
  authored?: { min: number; max: number };
}

/**
 * The age band a module accepts for a sex (D-CM102, #208): the hard limits are the only age rule that rejects a person;
 * the "authored" weight band is the example case's range and only prefers typical ages.
 * @param m Disease module.
 * @param sex Person's sex.
 * @returns Hard band and the authored example band (when the module has one).
 */
export function moduleAgeScope(m: DiseaseModuleT, sex: "male" | "female"): ModuleAgeScope {
  const applies = (c: ModuleConstraint): boolean => !c.sex || c.sex === sex;
  let min = 0, max = 150;
  for (const c of m.constraints.filter((x) => x.strength === "hard" && applies(x))) {
    min = Math.max(min, c.ageMin ?? 0);
    max = Math.min(max, c.ageMax ?? 150);
  }
  const bands = m.constraints.filter((c) => c.strength === "weight" && /authored/.test(c.id) && applies(c));
  const authored = bands.length ? { min: Math.min(...bands.map((c) => c.ageMin ?? 0)), max: Math.max(...bands.map((c) => c.ageMax ?? 150)) } : undefined;
  return { hard: { min, max }, ...(authored ? { authored } : {}) };
}

/**
 * Age-scope note for the auditor (D-CM102): only when the person lies outside the authored example case's age range but
 * inside the module's hard band. Persons inside the authored range get none, so their audit prompt (and cache key) is unchanged.
 * @param m Disease module.
 * @param row Person's constraint row.
 * @param scopeExcerpts Rendered "age scope" guideline excerpts (the medical basis of the band); may be empty.
 * @returns The note, or undefined when none applies.
 */
export function ageScopeNote(m: DiseaseModuleT, row: ConstraintRow, scopeExcerpts: string): string | undefined {
  const { hard, authored } = moduleAgeScope(m, row.sex);
  if (!authored || (row.age >= authored.min && row.age <= authored.max)) return undefined;
  if (row.age < hard.min || row.age > hard.max) return undefined;
  return [
    `- Accepted for ${row.sex === "female" ? "women" : "men"} aged ${hard.min} to ${hard.max} (the persona is ${row.age}, inside this range).`,
    `- The authored example case was written for ages ${authored.min} to ${authored.max}; that is the typical range, not a limit.`,
    ...(scopeExcerpts ? [scopeExcerpts] : []),
  ].join("\n");
}

/**
 * All constraint results for a (module, row, facts) combination: module constraints plus timeline and household checks.
 * @param m Disease module.
 * @param row Dataset row.
 * @param f Persona facts from the enrichment.
 * @returns Results; rejected iff a hard result has ok=false.
 */
export function evaluateModule(m: DiseaseModuleT, row: ConstraintRow, f: PersonaFacts = {}): ConstraintResult[] {
  return [...moduleConstraintResults(m, row), ...evaluateFacts(row, f)];
}
