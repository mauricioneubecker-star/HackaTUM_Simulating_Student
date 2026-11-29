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
  if (row.authored) out.push(...authoredBandResults(m, row));
  return out;
}

/**
 * Keep-person age rule (#208): the case audit checks the person against the guideline excerpt's authored age range (the
 * module's "authored band" weight constraints), so a person outside it fails the paid audit every time. For an authored
 * person the band is therefore a hard limit (stricter than the sampling band, which only weights dataset rows).
 * A module with no authored band for the person's sex has no such limit.
 * @param m Disease module.
 * @param row Constraint row of an authored person.
 * @returns One hard result, or none.
 */
export function authoredBandResults(m: DiseaseModuleT, row: ConstraintRow): ConstraintResult[] {
  const bands = m.constraints.filter((c) => c.strength === "weight" && /authored/.test(c.id) && (!c.sex || c.sex === row.sex));
  if (!bands.length) return [];
  const ok = bands.some((c) => (c.ageMin === undefined || row.age >= c.ageMin) && (c.ageMax === undefined || row.age <= c.ageMax));
  return [{
    id: "authored-age-band", level: "hard", ok,
    reason: `${m.label} module: the authored case is written for ${bands.map(describeBand).join(" / ")}, person is ${row.age}${ok ? "" : " (an authored person outside that range fails the case audit)"}`,
  }];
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
