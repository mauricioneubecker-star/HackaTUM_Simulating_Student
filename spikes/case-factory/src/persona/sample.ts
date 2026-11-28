/**
 * Seeded persona sampler (#128 part C, #125 B2/B8). Demographics come ONLY from a dataset row (never the LLM);
 * OCEAN is drawn from its own stream keyed on (seed, row) and independent of the row's demographic values; behaviour is derived from OCEAN (#146, #147).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rowSubstream, substream } from "./prng.js";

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
 * Draw OCEAN T-scores from their own stream, keyed on seed and row (#146) and independent of the row's demographic
 * values (B2): the stream never reads the row, only its index.
 * @param seed Base seed.
 * @param row Dataset row index.
 * @returns Five T-scores, rounded, clamped to 20..80.
 */
export function sampleOcean(seed: number, row = 0): SampledOcean {
  const r = rowSubstream(seed, row, "ocean");
  const t = (): number => Math.round(clamp(50 + 10 * r.normal(), 20, 80));
  return { O: t(), C: t(), E: t(), A: t(), N: t() };
}

/** Version of the OCEAN to behaviour mapping; recorded in the lock file (#147). */
export const BEHAVIOUR_MAP_VERSION = "behaviour-map@1";

/**
 * Pedagogical gain on the empirical effect sizes (research 10 section 4 recommends 1.5 to 2). Deliberate exaggeration so
 * the trait is audible in a short interview.
 */
export const DEFAULT_GAIN = 1.75;

/** Standard deviation of the seeded noise added to every latent score (research 10 section 4: N(0, 0.5)). */
const NOISE_SD = 0.5;

/** Starting rapport never exceeds this for a withdrawn, distrustful, minimising or concealing patient (coherence rule, #147). */
export const CLOSED_RAPPORT_CAP = 0.5;

/**
 * Derive behaviour from OCEAN plus seeded noise (#147, research 10 sections 3 and 4). OCEAN is the ONLY trait input (H3);
 * no demographics. Weights: strong 0.6, moderate 0.35, weak 0.15, times `gain`. Each parameter is a latent score
 * s = gain * sum(w * z) + noise with z = (T - 50) / 10.
 *
 * Mapping (`behaviour-map@1`):
 * - style: argmax over per-label scores plus noise: anxious 0.6N; distrustful 0.6(-A)+0.35N; impatient 0.6(-A)+0.35E+0.15(-C);
 *   stoic_minimiser 0.6(-N)+0.35(-E); verbose 0.6E+0.35O; withdrawn 0.6(-E)+0.35N; neutral = 0.8 - 0.5 max|z| (wins near 50).
 * - verbosity: s = 0.6E+0.15O+0.15N-0.15C; terse below -0.6, chatty above 0.6.
 * - disclosurePolicy: openness o = 0.35A+0.35E-0.15N; o>0.5 open, o<-1.0 concealing, else minimising if
 *   m = 0.35(-N)+0.35(-E)+0.15C is above 0.3 (stoic), otherwise guarded.
 * - rapportStart: 0.5 + 0.2 * gain * (0.35A - 0.15N + 0.15O) + small noise, clamped 0.1..0.9, and capped at
 *   {@link CLOSED_RAPPORT_CAP} for withdrawn/distrustful style or minimising/concealing disclosure.
 * @param ocean The persona's OCEAN T-scores.
 * @param seed Base seed (noise only).
 * @param row Dataset row index (noise only).
 * @param gain Gain on the weights (default {@link DEFAULT_GAIN}).
 * @returns Behaviour fields; deterministic per (ocean, seed, row, gain).
 */
export function sampleBehaviour(ocean: SampledOcean, seed: number, row = 0, gain: number = DEFAULT_GAIN): SampledBehaviour {
  const r = rowSubstream(seed, row, "behaviour");
  const noise = (): number => NOISE_SD * r.normal();
  const z = (t: number): number => (t - 50) / 10;
  const [O, C, E, A, N] = [z(ocean.O), z(ocean.C), z(ocean.E), z(ocean.A), z(ocean.N)];

  const styleScores: Record<SampledBehaviour["style"], number> = {
    anxious: gain * 0.6 * N,
    distrustful: gain * (0.6 * -A + 0.35 * N),
    impatient: gain * (0.6 * -A + 0.35 * E + 0.15 * -C),
    stoic_minimiser: gain * (0.6 * -N + 0.35 * -E),
    verbose: gain * (0.6 * E + 0.35 * O),
    withdrawn: gain * (0.6 * -E + 0.35 * N),
    neutral: 0.8 - 0.5 * Math.max(Math.abs(O), Math.abs(C), Math.abs(E), Math.abs(A), Math.abs(N)),
  };
  let style: SampledBehaviour["style"] = "neutral";
  let best = -Infinity;
  for (const s of STYLES) {
    const v = styleScores[s] + noise();
    if (v > best) { best = v; style = s; }
  }

  const vs = gain * (0.6 * E + 0.15 * O + 0.15 * N - 0.15 * C) + noise();
  const verbosity: SampledBehaviour["verbosity"] = vs < -0.6 ? "terse" : vs > 0.6 ? "chatty" : "average";

  const openness = gain * (0.35 * A + 0.35 * E - 0.15 * N) + noise();
  const minimising = gain * (0.35 * -N + 0.35 * -E + 0.15 * C) + noise();
  const disclosurePolicy: SampledBehaviour["disclosurePolicy"] =
    openness > 0.5 ? "open" : openness < -1.0 ? "concealing" : minimising > 0.3 ? "minimising" : "guarded";

  let rapport = 0.5 + 0.2 * gain * (0.35 * A - 0.15 * N + 0.15 * O) + 0.05 * r.normal();
  rapport = clamp(rapport, 0.1, 0.9);
  if (style === "withdrawn" || style === "distrustful" || disclosurePolicy === "minimising" || disclosurePolicy === "concealing") {
    rapport = Math.min(rapport, CLOSED_RAPPORT_CAP);
  }
  return { style, verbosity, disclosurePolicy, rapportStart: Math.round(rapport * 100) / 100 };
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
  const ocean = sampleOcean(seed, idx);
  return { seed, rowIndex: idx, row, ocean, behaviour: sampleBehaviour(ocean, seed, idx) };
}
