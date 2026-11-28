/**
 * Occupation handling for persona-enrich@3 (#149, research 02 R1 / 12): the dataset's occupation is German; the LLM and
 * the case text are English. A small label map covers the committed excerpt (the German term stays in the lock as an
 * input id), retired rows ("Nicht zutreffend" / employment status "Ruhestand") get a FORMER occupation drawn in code from
 * a stream keyed on (seed, row), so it is reproducible and the LLM never invents it.
 */
import { rowSubstream } from "./prng.js";
import type { NemotronRow } from "./sample.js";

/** German dataset occupation -> English label (the excerpt's occupations; unmapped terms are translated by the LLM, with the German term quoted). */
export const OCCUPATION_EN: Readonly<Record<string, string>> = {
  Warendisponent: "goods dispatcher (warehouse and logistics planner)",
  Kindergartenassistentin: "kindergarten assistant",
  Host: "restaurant host",
  "Chef de partie": "chef de partie (section chef in a restaurant kitchen)",
};

/** Dataset placeholder for "no occupation". */
export const NOT_APPLICABLE = "Nicht zutreffend";

/** Former occupations for retired rows (English, sex-neutral, ordinary for a German 70-year-old). */
export const FORMER_OCCUPATIONS: readonly string[] = [
  "bookkeeper in a small firm", "primary school teacher", "bus driver for the city transport company", "nurse's aide in a care home",
  "bank clerk", "electrician in a workshop", "shop assistant in a department store", "secretary in a council office",
  "machine operator in a factory", "baker", "postal worker", "warehouse worker", "hairdresser", "cook in a canteen",
  "craftsman carpenter", "sales representative",
];

/** Soft hyphen and zero-width characters that sneak in from the dataset. */
const INVISIBLE = /[­​‌‍⁠﻿]/g;

/**
 * Remove soft hyphens and zero-width characters.
 * @param s Text.
 * @returns Cleaned text.
 */
export function stripInvisible(s: string): string {
  return s.replace(INVISIBLE, "");
}

/**
 * English label of a German dataset occupation.
 * @param german Dataset value.
 * @returns The mapped English label, or undefined when the term is not in the map or is the placeholder.
 */
export function occupationEnglish(german: string): string | undefined {
  const clean = stripInvisible(german).trim();
  return Object.hasOwn(OCCUPATION_EN, clean) ? OCCUPATION_EN[clean] : undefined;
}

/**
 * Whether the row is retired (no current occupation).
 * @param row Dataset row.
 * @returns True for the placeholder occupation or employment status "Ruhestand".
 */
export function isRetired(row: Pick<NemotronRow, "occupation" | "employment_status">): boolean {
  return stripInvisible(row.occupation).trim() === NOT_APPLICABLE || row.employment_status === "Ruhestand";
}

/**
 * Deterministic former occupation of a retired row.
 * @param seed Base seed.
 * @param rowIndex Dataset row index.
 * @returns One of {@link FORMER_OCCUPATIONS}.
 */
export function formerOccupation(seed: number, rowIndex: number): string {
  return rowSubstream(seed, rowIndex, "former-occupation").pick(FORMER_OCCUPATIONS);
}
