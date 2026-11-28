/**
 * Seeded persona sampler (#128 part C, #125 B2/B8). Demographics come ONLY from a dataset row (never the LLM);
 * OCEAN and behaviour are drawn from separate seeded streams, independent of the row and of each other.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { substream } from "./prng.js";

/** One dataset row as exported by `scripts/nemotron-match.py --export` (German dataset values, unchanged). */
export interface NemotronRow {
  persona?: string;
  uuid: string;
  sex: string;
  age: number;
  marital_status: string;
  migration_background: string;
  household_type: string;
  housing_tenure: string;
  education_level: string;
  employment_status: string;
  job_position: string;
  industry: string;
  occupation: string;
  kreis: string;
  bundesland: string;
  country: string;
}

/** Big Five T-scores (mean 50, sd 10). */
export interface SampledOcean { O: number; C: number; E: number; A: number; N: number }

/** Behaviour draw; same value sets as `MvpBehaviour` in packages/shared/src/case.ts. */
export interface SampledBehaviour {
  style: "neutral" | "anxious" | "distrustful" | "impatient" | "stoic_minimiser" | "verbose" | "withdrawn";
  verbosity: "terse" | "average" | "chatty";
  disclosurePolicy: "open" | "guarded" | "minimising" | "concealing";
  rapportStart: number;
}

/** A sampled persona seed: row + behaviour, no LLM involved. */
export interface PersonaSeed {
  seed: number;
  rowIndex: number;
  row: NemotronRow;
  ocean: SampledOcean;
  behaviour: SampledBehaviour;
}

/** Default dataset path. */
export const DEFAULT_ROWS_PATH = fileURLToPath(new URL("../../../../cases/sources/nemotron-personas-germany.rows.json", import.meta.url));

const STYLES: SampledBehaviour["style"][] = ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"];
const VERBOSITY: SampledBehaviour["verbosity"][] = ["terse", "average", "chatty"];
const DISCLOSURE: SampledBehaviour["disclosurePolicy"][] = ["open", "guarded", "minimising", "concealing"];

/**
 * Load dataset rows.
 * @param path JSON file with a `rows` array; defaults to the committed excerpt.
 * @returns The rows.
 */
export function loadRows(path: string = DEFAULT_ROWS_PATH): NemotronRow[] {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { rows: NemotronRow[] };
  if (!Array.isArray(parsed.rows) || parsed.rows.length === 0) throw new Error(`no rows in ${path}`);
  return parsed.rows;
}

/**
 * Clamp helper.
 * @param x Value.
 * @param lo Lower bound.
 * @param hi Upper bound.
 * @returns x limited to [lo, hi].
 */
function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Draw OCEAN T-scores from their own stream (independent of the row, B2).
 * @param seed Base seed.
 * @returns Five T-scores, rounded, clamped to 20..80.
 */
export function sampleOcean(seed: number): SampledOcean {
  const r = substream(seed, "ocean");
  const t = (): number => Math.round(clamp(50 + 10 * r.normal(), 20, 80));
  return { O: t(), C: t(), E: t(), A: t(), N: t() };
}

/**
 * Draw behaviour from its own stream (independent of the row, B2).
 * @param seed Base seed.
 * @returns Behaviour fields.
 */
export function sampleBehaviour(seed: number): SampledBehaviour {
  const r = substream(seed, "behaviour");
  return {
    style: r.pick(STYLES),
    verbosity: r.pick(VERBOSITY),
    disclosurePolicy: r.pick(DISCLOSURE),
    rapportStart: Math.round(r.next() * 100) / 100,
  };
}

/**
 * Sample a persona seed. The row is chosen uniformly from its own stream unless `rowIndex` is forced.
 * @param rows Dataset rows.
 * @param seed Integer seed.
 * @param rowIndex Optional forced row index (CLI `--row N`).
 * @returns The same inputs always give the same result.
 */
export function samplePersona(rows: readonly NemotronRow[], seed: number, rowIndex?: number): PersonaSeed {
  const idx = rowIndex ?? substream(seed, "row").int(rows.length);
  const row = rows[idx];
  if (!row) throw new Error(`row ${idx} out of range (0..${rows.length - 1})`);
  return { seed, rowIndex: idx, row, ocean: sampleOcean(seed), behaviour: sampleBehaviour(seed) };
}
