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

export const STYLES: SampledBehaviour["style"][] = ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"];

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

/** Versions of the OCEAN to behaviour mapping; the one used is recorded in the lock file (#147, #163). */
export const BEHAVIOUR_MAP_VERSIONS = ["behaviour-map@1", "behaviour-map@2"] as const;
export type BehaviourMapVersion = (typeof BEHAVIOUR_MAP_VERSIONS)[number];

/**
 * Default mapping version. Stays `behaviour-map@1` while the committed generated cases (r0/r2 seed 7) were made with it:
 * @2 changes their behaviour and so the binding and audit prompts, which would turn their replay into a cache miss
 * until a paid regenerate (#163). Flip this constant together with that regenerate.
 */
export const DEFAULT_BEHAVIOUR_MAP: BehaviourMapVersion = "behaviour-map@1";

/** @deprecated Use {@link DEFAULT_BEHAVIOUR_MAP}; kept for callers of #147. */
export const BEHAVIOUR_MAP_VERSION = DEFAULT_BEHAVIOUR_MAP;

/**
 * Parse a mapping version from a CLI or option value (`1`, `2`, `behaviour-map@2`).
 * @param v The value.
 * @returns The version.
 * @throws On an unknown version.
 */
export function parseBehaviourMap(v: string): BehaviourMapVersion {
  const full = /^\d+$/.test(v) ? `behaviour-map@${v}` : v;
  if (!(BEHAVIOUR_MAP_VERSIONS as readonly string[]).includes(full)) throw new Error(`unknown behaviour map "${v}" (known: ${BEHAVIOUR_MAP_VERSIONS.join(", ")})`);
  return full as BehaviourMapVersion;
}

/**
 * Pedagogical gain on the empirical effect sizes (research 10 section 4 recommends 1.5 to 2). Deliberate exaggeration so
 * the trait is audible in a short interview.
 */
export const DEFAULT_GAIN = 1.75;

/** Standard deviation of the seeded noise added to every latent score (research 10 section 4: N(0, 0.5)). */
const NOISE_SD = 0.5;

/** Starting rapport never exceeds this for a withdrawn, distrustful, minimising or concealing patient (coherence rule, #147); @2 adds stoic (#163). */
export const CLOSED_RAPPORT_CAP = 0.5;

/** Styles whose starting rapport is capped at {@link CLOSED_RAPPORT_CAP}, per mapping version. */
export const CAPPED_STYLES: Record<BehaviourMapVersion, readonly SampledBehaviour["style"][]> = {
  "behaviour-map@1": ["withdrawn", "distrustful"],
  "behaviour-map@2": ["withdrawn", "distrustful", "stoic_minimiser"],
};

/**
 * Derive behaviour from OCEAN plus seeded noise (#147, #163, research 10 sections 3 and 4). OCEAN is the ONLY trait
 * input (H3); no demographics.
 * @param ocean The persona's OCEAN T-scores.
 * @param seed Base seed (noise only).
 * @param row Dataset row index (noise only).
 * @param gain Gain on the weights (default {@link DEFAULT_GAIN}).
 * @param version Mapping version (default {@link DEFAULT_BEHAVIOUR_MAP}); see {@link behaviourV1} and {@link behaviourV2}.
 * @returns Behaviour fields; deterministic per (ocean, seed, row, gain, version).
 */
export function sampleBehaviour(ocean: SampledOcean, seed: number, row = 0, gain: number = DEFAULT_GAIN, version: BehaviourMapVersion = DEFAULT_BEHAVIOUR_MAP): SampledBehaviour {
  return version === "behaviour-map@2" ? behaviourV2(ocean, seed, row, gain) : behaviourV1(ocean, seed, row, gain);
}

/** z-scores of OCEAN T-scores, in O, C, E, A, N order. */
function zScores(ocean: SampledOcean): [number, number, number, number, number] {
  const z = (t: number): number => (t - 50) / 10;
  return [z(ocean.O), z(ocean.C), z(ocean.E), z(ocean.A), z(ocean.N)];
}

/**
 * `behaviour-map@1` (#147). Weights: strong 0.6, moderate 0.35, weak 0.15, times `gain`. Each parameter is a latent
 * score s = gain * sum(w * z) + noise with z = (T - 50) / 10.
 * - style: argmax over per-label scores plus noise: anxious 0.6N; distrustful 0.6(-A)+0.35N; impatient 0.6(-A)+0.35E+0.15(-C);
 *   stoic_minimiser 0.6(-N)+0.35(-E); verbose 0.6E+0.35O; withdrawn 0.6(-E)+0.35N; neutral = 0.8 - 0.5 max|z| (wins near 50).
 * - verbosity: s = 0.6E+0.15O+0.15N-0.15C; terse below -0.6, chatty above 0.6.
 * - disclosurePolicy: openness o = 0.35A+0.35E-0.15N; o>0.5 open, o<-1.0 concealing, else minimising if
 *   m = 0.35(-N)+0.35(-E)+0.15C is above 0.3 (stoic), otherwise guarded.
 * - rapportStart: 0.5 + 0.2 * gain * (0.35A - 0.15N + 0.15O) + small noise, clamped 0.1..0.9, and capped at
 *   {@link CLOSED_RAPPORT_CAP} for withdrawn/distrustful style or minimising/concealing disclosure.
 * Known skews (#163, fixed in @2): neutral is rare (~5 %), two-driver labels win the argmax more often, distrustful
 * comes out concealing, overanxious guarded, and stoic is not rapport-capped.
 * @param ocean OCEAN T-scores.
 * @param seed Base seed.
 * @param row Dataset row index.
 * @param gain Gain on the weights.
 * @returns Behaviour fields. Byte-for-byte the #147 mapping: the committed generated cases depend on it.
 */
export function behaviourV1(ocean: SampledOcean, seed: number, row: number, gain: number): SampledBehaviour {
  const r = rowSubstream(seed, row, "behaviour");
  const noise = (): number => NOISE_SD * r.normal();
  const [O, C, E, A, N] = zScores(ocean);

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
  if (CAPPED_STYLES["behaviour-map@1"].includes(style) || disclosurePolicy === "minimising" || disclosurePolicy === "concealing") {
    rapport = Math.min(rapport, CLOSED_RAPPORT_CAP);
  }
  return { style, verbosity, disclosurePolicy, rapportStart: Math.round(rapport * 100) / 100 };
}

/** One OCEAN trait key. */
type Trait = keyof SampledOcean;

/** @2 style drivers: weights per trait (z-scores), from the research 10 table (strong 0.6, moderate 0.35, weak 0.15). */
const STYLE_WEIGHTS_V2: Record<Exclude<SampledBehaviour["style"], "neutral">, Partial<Record<Trait, number>>> = {
  anxious: { N: 0.6 },
  distrustful: { A: -0.6, N: 0.35 },
  impatient: { A: -0.6, E: 0.35, C: -0.15 },
  stoic_minimiser: { N: -0.6, E: -0.35 },
  verbose: { E: 0.6, O: 0.35 },
  withdrawn: { E: -0.6, N: 0.35 },
};

/**
 * @2 style intercepts, fitted on 20k population draws (independent N(50, 10) OCEAN; `fitStyleIntercepts(20000, 60)`
 * in `review/calibrate.ts`, rounded) so the base rates come out near {@link STYLE_TARGETS_V2}. Changing them changes
 * @2 draws: bump the version if a cached case used @2.
 */
export const STYLE_INTERCEPTS_V2: Record<SampledBehaviour["style"], number> = {
  neutral: 2.39, anxious: 0.06, distrustful: 0.27, impatient: 0.17, stoic_minimiser: -0.29, verbose: -0.17, withdrawn: -0.04,
};

/**
 * @2 target base rates of the styles in the population (a design choice, #163): neutral is the largest single label,
 * the six marked styles share the rest evenly, so no label dominates by construction.
 */
export const STYLE_TARGETS_V2: Record<SampledBehaviour["style"], number> = {
  neutral: 0.3, anxious: 0.7 / 6, distrustful: 0.7 / 6, impatient: 0.7 / 6, stoic_minimiser: 0.7 / 6, verbose: 0.7 / 6, withdrawn: 0.7 / 6,
};

/** Research 10 section 4: an extreme score (T >= 70 or <= 30) on a strong driver forces the matching label with p >= this. */
export const EXTREME_OVERRIDE_P = 0.85;
/** T-score bounds of an extreme score. */
export const EXTREME_HIGH = 70;
export const EXTREME_LOW = 30;

/** Strong-driver poles (weight 0.6) and the labels they force; several labels per pole are ranked by their score. */
const EXTREME_POLES: { trait: Trait; high: boolean; labels: SampledBehaviour["style"][] }[] = [
  { trait: "N", high: true, labels: ["anxious"] },
  { trait: "N", high: false, labels: ["stoic_minimiser"] },
  { trait: "A", high: false, labels: ["distrustful", "impatient"] },
  { trait: "E", high: true, labels: ["verbose"] },
  { trait: "E", high: false, labels: ["withdrawn"] },
];

/**
 * @2 disclosure base per style (ordered latent: high = open, low = concealing). Research 10 presets: neutral, anxious
 * (overanxious) and verbose are open; distrustful is guarded until rapport rises; withdrawn guarded to concealing;
 * impatient guarded. Stoic goes to minimising through the minimising branch.
 */
export const DISCLOSURE_BASE_V2: Record<SampledBehaviour["style"], number> = {
  neutral: 0.9, anxious: 0.9, verbose: 1.1, impatient: 0, distrustful: 0, withdrawn: -0.7, stoic_minimiser: 0,
};

/**
 * @2 style scores without noise: each label's weight vector is scaled to unit length and then to the strong weight
 * (0.6 * gain), so a two-driver label no longer has a larger spread than a one-driver label (#163); plus the fitted
 * intercept. Neutral falls with the largest |z|.
 * @param ocean OCEAN T-scores.
 * @param gain Gain.
 * @param intercepts Per-label intercepts (default the fitted {@link STYLE_INTERCEPTS_V2}; the fit passes candidates).
 * @returns Score per style.
 */
export function styleScoresV2(ocean: SampledOcean, gain: number = DEFAULT_GAIN, intercepts: Record<SampledBehaviour["style"], number> = STYLE_INTERCEPTS_V2): Record<SampledBehaviour["style"], number> {
  const [O, C, E, A, N] = zScores(ocean);
  const z: Record<Trait, number> = { O, C, E, A, N };
  const out = { neutral: intercepts.neutral - gain * 0.6 * Math.max(Math.abs(O), Math.abs(C), Math.abs(E), Math.abs(A), Math.abs(N)) } as Record<SampledBehaviour["style"], number>;
  for (const [label, w] of Object.entries(STYLE_WEIGHTS_V2) as [Exclude<SampledBehaviour["style"], "neutral">, Partial<Record<Trait, number>>][]) {
    const entries = Object.entries(w) as [Trait, number][];
    const norm = Math.sqrt(entries.reduce((s, [, v]) => s + v * v, 0));
    out[label] = intercepts[label] + gain * 0.6 * entries.reduce((s, [t, v]) => s + v * z[t], 0) / norm;
  }
  return out;
}

/**
 * The label an extreme score forces (research 10 section 4), if any: among the labels of every extreme strong-driver
 * pole, the one with the highest {@link styleScoresV2} score.
 * @param ocean OCEAN T-scores.
 * @param gain Gain.
 * @returns The forced label, or undefined when no strong driver is extreme.
 */
export function extremeStyle(ocean: SampledOcean, gain: number = DEFAULT_GAIN): SampledBehaviour["style"] | undefined {
  const scores = styleScoresV2(ocean, gain);
  const labels = EXTREME_POLES.filter((p) => (p.high ? ocean[p.trait] >= EXTREME_HIGH : ocean[p.trait] <= EXTREME_LOW)).flatMap((p) => p.labels);
  let best: SampledBehaviour["style"] | undefined;
  for (const l of labels) if (best === undefined || scores[l] > scores[best]) best = l;
  return best;
}

/**
 * `behaviour-map@2` (#163, research 10 section 4). Changes against @1:
 * - style: per-label weights normalised (see {@link styleScoresV2}), intercepts fitted to {@link STYLE_TARGETS_V2};
 *   argmax with N(0, 0.5) noise. Extreme override: if a strong driver is extreme, {@link extremeStyle} is taken with
 *   p = {@link EXTREME_OVERRIDE_P}, else the normal draw (which may pick it too), so its probability is >= 0.85.
 * - disclosurePolicy: ordered latent o = base[style] + gain * 0.1 * (A + E) + noise (weak: the style already carries A and E); o > 0.5 open, o < -1.0
 *   concealing, else guarded; minimising instead of open/guarded for stoic style, or when m = gain * (0.35(-N) +
 *   0.35(-E) + 0.15C) + noise is above 1.2. The style dominates (distrustful mostly guarded, anxious mostly open).
 * - verbosity: unchanged.
 * - rapportStart: same formula; the cap also covers stoic style ({@link CAPPED_STYLES}).
 * The draw order of the stream is fixed: override coin, 7 style noises, verbosity, disclosure, minimising, rapport.
 * @param ocean OCEAN T-scores.
 * @param seed Base seed.
 * @param row Dataset row index.
 * @param gain Gain on the weights.
 * @returns Behaviour fields.
 */
export function behaviourV2(ocean: SampledOcean, seed: number, row: number, gain: number): SampledBehaviour {
  const r = rowSubstream(seed, row, "behaviour@2");
  const noise = (): number => NOISE_SD * r.normal();
  const [O, C, E, A, N] = zScores(ocean);

  const coin = r.next();
  const scores = styleScoresV2(ocean, gain);
  let style: SampledBehaviour["style"] = "neutral";
  let best = -Infinity;
  for (const s of STYLES) {
    const v = scores[s] + noise();
    if (v > best) { best = v; style = s; }
  }
  const forced = extremeStyle(ocean, gain);
  if (forced && coin < EXTREME_OVERRIDE_P) style = forced;

  const vs = gain * (0.6 * E + 0.15 * O + 0.15 * N - 0.15 * C) + noise();
  const verbosity: SampledBehaviour["verbosity"] = vs < -0.6 ? "terse" : vs > 0.6 ? "chatty" : "average";

  const o = DISCLOSURE_BASE_V2[style] + gain * 0.1 * (A + E) + noise();
  const m = gain * (0.35 * -N + 0.35 * -E + 0.15 * C) + noise();
  const disclosurePolicy: SampledBehaviour["disclosurePolicy"] =
    o < -1.0 ? "concealing" : style === "stoic_minimiser" || m > 1.2 ? "minimising" : o > 0.5 ? "open" : "guarded";

  let rapport = 0.5 + 0.2 * gain * (0.35 * A - 0.15 * N + 0.15 * O) + 0.05 * r.normal();
  rapport = clamp(rapport, 0.1, 0.9);
  if (CAPPED_STYLES["behaviour-map@2"].includes(style) || disclosurePolicy === "minimising" || disclosurePolicy === "concealing") {
    rapport = Math.min(rapport, CLOSED_RAPPORT_CAP);
  }
  return { style, verbosity, disclosurePolicy, rapportStart: Math.round(rapport * 100) / 100 };
}

/**
 * Sample a persona seed. The row is chosen uniformly from its own stream unless `rowIndex` is forced.
 * @param rows Dataset rows.
 * @param seed Integer seed.
 * @param rowIndex Optional forced row index (CLI `--row N`).
 * @param behaviourMap Behaviour mapping version (default {@link DEFAULT_BEHAVIOUR_MAP}, #163).
 * @returns The same inputs always give the same result.
 */
export function samplePersona(rows: readonly NemotronRow[], seed: number, rowIndex?: number, behaviourMap: BehaviourMapVersion = DEFAULT_BEHAVIOUR_MAP): PersonaSeed {
  const idx = rowIndex ?? substream(seed, "row").int(rows.length);
  const row = rows[idx];
  if (!row) throw new Error(`row ${idx} out of range (0..${rows.length - 1})`);
  const ocean = sampleOcean(seed, idx);
  return { seed, rowIndex: idx, row, ocean, behaviour: sampleBehaviour(ocean, seed, idx, DEFAULT_GAIN, behaviourMap) };
}
