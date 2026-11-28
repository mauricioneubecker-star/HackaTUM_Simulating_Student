/**
 * Constraint types of the case-factory spike (#128 part C, #125 §3.3). `DiseaseModule` here is a minimal LOCAL type;
 * the integrator reconciles it with the registry schema of parts A/B (#125 §2.3).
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

/** Minimal disease-module constraint fields. */
export interface DiseaseModule {
  id: string;
  /** Display name for explanations, e.g. "angina". */
  label: string;
  minAge?: number;
  maxAge?: number;
  /** Allowed sexes; omitted = any. */
  sex?: ("male" | "female")[];
  /** Pregnancy makes the module impossible or unsafe. */
  pregnancyContraindicated?: boolean;
  /** Persona fact tags (e.g. "anticoagulant-allergy") that make the module infeasible. */
  contraindicatedTags?: string[];
  /** Soft age preference: weight multiplier inside [min, max]; outside it is 1 (never rejects). */
  ageWeights?: { min: number; max: number; weight: number; mechanism: string }[];
}

/** The part of the dataset row constraints look at (English sex, German household/marital values as in the dataset). */
export interface ConstraintRow {
  /** Dataset row index for explanations. */
  index: number;
  age: number;
  sex: "male" | "female";
  householdType?: string;
  maritalStatus?: string;
}

/** Household claim kinds written by the enrichment or the disease-first exposure drawing. */
export type HouseholdClaim = "sees-child-at-weekends" | "lives-with-partner" | "child-at-home";

/** Timeline and household facts about the persona/case (from enrichment and exposures). */
export interface PersonaFacts {
  smoking?: { startAge: number; packsPerDay: number; packYears?: number };
  yearsInCurrentJob?: number;
  children?: { age: number }[];
  pregnant?: boolean;
  claims?: HouseholdClaim[];
  tags?: string[];
}
