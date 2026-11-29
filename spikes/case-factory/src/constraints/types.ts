/**
 * Constraint types of the case-factory spike (#128 part C, #125 §3.3). The disease module itself is the zod type of
 * `disease/schema.ts`; its age/sex constraints are evaluated in `module.ts`.
 */

/** hard = reject, warn = report, weight = sampling weight only (never rejects, B4). */
export type ConstraintLevel = "hard" | "warn" | "weight";

/** One constraint evaluation. */
export interface ConstraintResult {
  id: string;
  level: ConstraintLevel;
  ok: boolean;
  /** Plain-English reason (also given when ok). */
  reason: string;
  /** Only for level "weight": the multiplier applied. */
  weight?: number;
}

/** The part of the dataset row constraints look at (English sex, German household/marital values as in the dataset). */
export interface ConstraintRow {
  /** Dataset row index for explanations. */
  index: number;
  age: number;
  sex: "male" | "female";
  householdType?: string;
  maritalStatus?: string;
  /** Set only for a person authored in a case (#208, keep-person): the module's authored age band is then a hard limit. */
  authored?: true;
}

/** Household claim kinds written by the enrichment or the disease-first exposure drawing. */
export type HouseholdClaim = "sees-child-at-weekends" | "lives-with-partner" | "no-partner-at-home" | "child-at-home";

/** Timeline and household facts about the persona/case (from enrichment and the assembly's exposure parameters). */
export interface PersonaFacts {
  smoking?: { startAge: number; packsPerDay: number; packYears?: number };
  /** Hypertension diagnosed this many years ago (derived from the assembly, relative to the age). */
  hypertension?: { yearsAgo: number };
  yearsInCurrentJob?: number;
  children?: { age: number }[];
  claims?: HouseholdClaim[];
}
