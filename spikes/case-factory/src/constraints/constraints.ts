/**
 * Timeline and household checks in code (#128 part C, #125 §3.3). Each check returns `ConstraintResult`s with a readable
 * reason. Demographics are only used for feasibility (household consistency, timelines), never as risk predicates (B1).
 * The module's own age/sex constraints live in `module.ts`.
 */
import type { ConstraintResult, ConstraintRow, HouseholdClaim, PersonaFacts } from "./types.js";

/** Earliest plausible age to start smoking. */
const MIN_SMOKING_START_AGE = 10;
/** Earliest plausible working age. */
const MIN_WORK_START_AGE = 14;
/** Plausible parent age bounds at a child's birth. */
const MIN_PARENT_AGE_HARD = 14;
const MIN_PARENT_AGE_WARN = 18;
const MAX_MOTHER_AGE = 52;
const MAX_FATHER_AGE_WARN = 65;
/** Earliest plausible age for a hypertension diagnosis. */
const MIN_HYPERTENSION_ONSET_AGE = 18;

const SINGLE_PARENT = "Alleinerziehende Elternteile";
const COUPLE_WITH_KIDS = "Paare mit Kind(ern)";
const COUPLE_WITHOUT_KIDS = "Paare ohne Kind(er)";
const LIVES_ALONE = "Einpersonenhaushalte (Singlehaushalte)";
const WIDOWED = "Verwitwet";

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
  if (f.hypertension) {
    const onset = row.age - f.hypertension.yearsAgo;
    const ok = f.hypertension.yearsAgo >= 0 && onset >= MIN_HYPERTENSION_ONSET_AGE;
    out.push({ id: "timeline.hypertension", level: "hard", ok, reason: `hypertension diagnosed ${f.hypertension.yearsAgo} years ago, person is ${row.age} (onset at ${onset}, earliest plausible ${MIN_HYPERTENSION_ONSET_AGE})` });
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
 * Household claims that follow from the dataset row's household type alone (#206): the dataset decides whether a partner
 * and children live in the household, never an LLM boolean. Household types the rules do not know give no claim.
 * @param row Dataset row (only `householdType` is read).
 * @returns The partner claim (couple: lives with partner; alone or single parent: no partner at home) and the child claim
 *   (couple with children or single parent).
 */
export function householdClaims(row: Pick<ConstraintRow, "householdType">): HouseholdClaim[] {
  const h = row.householdType;
  const out: HouseholdClaim[] = [];
  if (h === COUPLE_WITHOUT_KIDS || h === COUPLE_WITH_KIDS) out.push("lives-with-partner");
  else if (h === LIVES_ALONE || h === SINGLE_PARENT) out.push("no-partner-at-home");
  if (h === COUPLE_WITH_KIDS || h === SINGLE_PARENT) out.push("child-at-home");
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
      const widowed = row.maritalStatus === WIDOWED;
      out.push({ id: "household.lives-with-partner.marital", level: "warn", ok: !widowed, reason: widowed ? `"lives with partner" for a person whose marital status is "${row.maritalStatus}" (a new partner is possible but unusual)` : `"lives with partner" fits marital status "${row.maritalStatus ?? "unknown"}"` });
    } else if (claim === "no-partner-at-home") {
      const bad = h === COUPLE_WITHOUT_KIDS || h === COUPLE_WITH_KIDS;
      out.push({ id: "household.no-partner-at-home", level: "hard", ok: !bad, reason: bad ? `"no partner at home" contradicts household "${h}" (a couple household)` : `"no partner at home" fits household "${h ?? "unknown"}"` });
    } else {
      const bad = h === LIVES_ALONE || h === COUPLE_WITHOUT_KIDS;
      out.push({ id: "household.child-at-home", level: "hard", ok: !bad, reason: bad ? `"child at home" contradicts household "${h}"` : `"child at home" fits household "${h ?? "unknown"}"` });
    }
  }
  return out;
}

/**
 * Timeline and household checks for one row and its facts (the module's own constraints are added by `evaluateModule`).
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns All timeline and household results.
 */
export function evaluateFacts(row: ConstraintRow, f: PersonaFacts = {}): ConstraintResult[] {
  return [...timelineConstraints(row, f), ...householdConstraints(row, f)];
}

/**
 * Whether results contain a hard failure.
 * @param results Constraint results.
 * @returns True if the combination is rejected.
 */
export function isRejected(results: ConstraintResult[]): boolean {
  return results.some((r) => r.level === "hard" && !r.ok);
}
