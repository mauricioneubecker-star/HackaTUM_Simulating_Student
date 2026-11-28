/**
 * Hard/warn/weight constraints in code (#128 part C, #125 §3.3). Each check returns `ConstraintResult`s with a readable
 * reason. Demographics are only used for feasibility (age, sex, household consistency), never as risk predicates (B1).
 */
import type { ConstraintResult, ConstraintRow, DiseaseModule, PersonaFacts } from "./types.js";

/** Earliest plausible age to start smoking. */
const MIN_SMOKING_START_AGE = 10;
/** Earliest plausible working age. */
const MIN_WORK_START_AGE = 14;
/** Plausible parent age bounds at a child's birth. */
const MIN_PARENT_AGE_HARD = 14;
const MIN_PARENT_AGE_WARN = 18;
const MAX_MOTHER_AGE = 52;
const MAX_FATHER_AGE_WARN = 65;
/** Fertile-age window for pregnancy. */
const PREGNANCY_AGE = { min: 12, max: 52 };

const SINGLE_PARENT = "Alleinerziehende Elternteile";
const COUPLE_WITH_KIDS = "Paare mit Kind(ern)";
const LIVES_ALONE = "Einpersonenhaushalte (Singlehaushalte)";

/**
 * Age and sex ranges from the disease module.
 * @param m Disease module.
 * @param row Dataset row.
 * @returns Results for age.min, age.max, sex (only those the module defines).
 */
export function ageSexConstraints(m: DiseaseModule, row: ConstraintRow): ConstraintResult[] {
  const out: ConstraintResult[] = [];
  if (m.minAge !== undefined) {
    out.push({ id: "age.min", level: "hard", ok: row.age >= m.minAge, reason: `${m.label} module min age ${m.minAge}, person is ${row.age}` });
  }
  if (m.maxAge !== undefined) {
    out.push({ id: "age.max", level: "hard", ok: row.age <= m.maxAge, reason: `${m.label} module max age ${m.maxAge}, person is ${row.age}` });
  }
  if (m.sex) {
    out.push({ id: "sex", level: "hard", ok: m.sex.includes(row.sex), reason: `${m.label} module allows ${m.sex.join("/")}, person is ${row.sex}` });
  }
  return out;
}

/**
 * Timeline feasibility: smoking, job tenure, children's ages vs the parent's age.
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns Results for each fact that is present.
 */
export function timelineConstraints(row: ConstraintRow, f: PersonaFacts): ConstraintResult[] {
  const out: ConstraintResult[] = [];
  if (f.smoking) {
    const { startAge, packsPerDay } = f.smoking;
    const years = row.age - startAge;
    const startOk = startAge >= MIN_SMOKING_START_AGE && startAge <= row.age;
    out.push({
      id: "timeline.smoking.start", level: "hard", ok: startOk,
      reason: startOk ? `started smoking at ${startAge}, person is ${row.age}` : `started smoking at ${startAge}, impossible for a ${row.age}-year-old (needs ${MIN_SMOKING_START_AGE}..${row.age})`,
    });
    if (f.smoking.packYears !== undefined) {
      const max = Math.max(0, years) * packsPerDay;
      const ok = f.smoking.packYears <= max + 1e-9;
      out.push({ id: "timeline.smoking.packyears", level: "hard", ok, reason: `${f.smoking.packYears} pack-years claimed, at most ${max} possible (${packsPerDay} packs/day for ${Math.max(0, years)} years)` });
    }
  }
  if (f.yearsInCurrentJob !== undefined) {
    const ok = f.yearsInCurrentJob <= row.age - MIN_WORK_START_AGE;
    out.push({ id: "timeline.job", level: "hard", ok, reason: `${f.yearsInCurrentJob} years in current job, person is ${row.age} (work from ${MIN_WORK_START_AGE} at the earliest)` });
  }
  (f.children ?? []).forEach((c, i) => {
    const at = row.age - c.age;
    const maxAt = row.sex === "female" ? MAX_MOTHER_AGE : Infinity;
    const hardOk = at >= MIN_PARENT_AGE_HARD && at <= maxAt && c.age >= 0;
    out.push({ id: `timeline.child.${i}`, level: "hard", ok: hardOk, reason: `child ${i + 1} is ${c.age}, so the parent was ${at} at the birth (allowed ${MIN_PARENT_AGE_HARD}..${row.sex === "female" ? MAX_MOTHER_AGE : "any"})` });
    const warnOk = at >= MIN_PARENT_AGE_WARN && !(row.sex === "male" && at > MAX_FATHER_AGE_WARN);
    out.push({ id: `timeline.child.${i}.unusual`, level: "warn", ok: warnOk, reason: `parent aged ${at} at the birth of child ${i + 1}${warnOk ? "" : " is unusual"}` });
  });
  return out;
}

/**
 * Pregnancy and contraindication hooks.
 * @param m Disease module.
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns Results (empty when nothing applies).
 */
export function pregnancyConstraints(m: DiseaseModule, row: ConstraintRow, f: PersonaFacts): ConstraintResult[] {
  const out: ConstraintResult[] = [];
  if (f.pregnant) {
    const ok = row.sex === "female" && row.age >= PREGNANCY_AGE.min && row.age <= PREGNANCY_AGE.max;
    out.push({ id: "pregnancy.feasible", level: "hard", ok, reason: `pregnancy for a ${row.age}-year-old ${row.sex === "female" ? "woman" : "man"} (feasible: women ${PREGNANCY_AGE.min}..${PREGNANCY_AGE.max})` });
    if (m.pregnancyContraindicated) {
      out.push({ id: "pregnancy.contraindicated", level: "hard", ok: false, reason: `${m.label} module is contraindicated in pregnancy` });
    }
  }
  for (const tag of m.contraindicatedTags ?? []) {
    const hit = (f.tags ?? []).includes(tag);
    out.push({ id: `contraindication.${tag}`, level: "hard", ok: !hit, reason: hit ? `person has "${tag}", contraindicated for ${m.label}` : `no "${tag}" fact` });
  }
  return out;
}

/**
 * Household consistency between dataset household type and persona claims.
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns Results for each claim.
 */
export function householdConstraints(row: ConstraintRow, f: PersonaFacts): ConstraintResult[] {
  const out: ConstraintResult[] = [];
  const h = row.householdType;
  for (const claim of f.claims ?? []) {
    if (claim === "sees-child-at-weekends") {
      const bad = h === SINGLE_PARENT || h === COUPLE_WITH_KIDS;
      out.push({ id: "household.sees-child-at-weekends", level: "hard", ok: !bad, reason: bad ? `"sees child at weekends" implies the child lives elsewhere, but household is "${h}" (children live in it)` : `"sees child at weekends" fits household "${h ?? "unknown"}"` });
    } else if (claim === "lives-with-partner") {
      const bad = h === LIVES_ALONE || h === SINGLE_PARENT;
      out.push({ id: "household.lives-with-partner", level: "hard", ok: !bad, reason: bad ? `"lives with partner" contradicts household "${h}"` : `"lives with partner" fits household "${h ?? "unknown"}"` });
    } else {
      const bad = h === LIVES_ALONE;
      out.push({ id: "household.child-at-home", level: "hard", ok: !bad, reason: bad ? `"child at home" contradicts household "${h}"` : `"child at home" fits household "${h ?? "unknown"}"` });
    }
  }
  return out;
}

/**
 * Soft age weights (never reject, B4).
 * @param m Disease module.
 * @param row Dataset row.
 * @returns One weight result per matching band.
 */
export function weightConstraints(m: DiseaseModule, row: ConstraintRow): ConstraintResult[] {
  return (m.ageWeights ?? []).filter((b) => row.age >= b.min && row.age <= b.max).map((b, i) => ({
    id: `weight.age.${i}`, level: "weight" as const, ok: true, weight: b.weight,
    reason: `age ${row.age} in ${b.min}..${b.max}: sampling weight x${b.weight} (${b.mechanism})`,
  }));
}

/**
 * Evaluate every constraint for a (disease, row, facts) combination.
 * @param m Disease module.
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns All results; the combination is accepted iff no result with level "hard" has ok=false.
 */
export function evaluateConstraints(m: DiseaseModule, row: ConstraintRow, f: PersonaFacts = {}): ConstraintResult[] {
  return [...ageSexConstraints(m, row), ...timelineConstraints(row, f), ...pregnancyConstraints(m, row, f), ...householdConstraints(row, f), ...weightConstraints(m, row)];
}

/**
 * Whether results contain a hard failure.
 * @param results Constraint results.
 * @returns True if the combination is rejected.
 */
export function isRejected(results: ConstraintResult[]): boolean {
  return results.some((r) => r.level === "hard" && !r.ok);
}
