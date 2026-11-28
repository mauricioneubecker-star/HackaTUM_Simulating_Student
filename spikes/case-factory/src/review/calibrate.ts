/**
 * Behaviour-map calibration (#163): population statistics of a mapping version (style, disclosure and verbosity base
 * rates, stoic rapport, lie rate, research 10 presets) and the fit of the @2 style intercepts. Free: sampler only, no
 * LLM. Used by the `report --sample` CLI, the tests that pin the rates, and to regenerate `STYLE_INTERCEPTS_V2`.
 */
import { LIE_RULE_FOR_MAP, decideLie, type LieRuleVersion } from "../binding/lie.js";
import { rowSubstream } from "../persona/prng.js";
import {
  DEFAULT_GAIN,
  EXTREME_OVERRIDE_P,
  STYLES,
  STYLE_TARGETS_V2,
  extremeStyle,
  sampleBehaviour,
  sampleOcean,
  styleScoresV2,
  type BehaviourMapVersion,
  type SampledBehaviour,
  type SampledOcean,
} from "../persona/sample.js";

/** Research 10 section 5 presets (OCEAN T-scores). */
export const PRESETS: Record<string, SampledOcean> = {
  neutral: { O: 50, C: 50, E: 50, A: 50, N: 50 },
  overanxious: { O: 50, C: 50, E: 55, A: 55, N: 75 },
  distrustful: { O: 45, C: 50, E: 40, A: 25, N: 60 },
  stoic: { O: 40, C: 55, E: 35, A: 50, N: 25 },
  verbose: { O: 65, C: 40, E: 75, A: 60, N: 50 },
  impatient: { O: 50, C: 45, E: 60, A: 30, N: 55 },
  withdrawn: { O: 45, C: 50, E: 25, A: 55, N: 65 },
};

/** Share of each value, rounded to 0.001, keys sorted. */
export type Shares = Record<string, number>;

/**
 * Shares of the values in a list.
 * @param xs Values.
 * @returns Value -> share in [0, 1], keys sorted.
 */
export function shares(xs: readonly string[]): Shares {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.fromEntries(Object.keys(m).sort().map((k) => [k, Math.round((m[k]! / xs.length) * 1000) / 1000]));
}

/** Population statistics of one mapping version. */
export interface BehaviourStats {
  version: BehaviourMapVersion;
  /** Lie rule behind `lieRate`. */
  lieRule: LieRuleVersion;
  n: number;
  style: Shares;
  disclosure: Shares;
  verbosity: Shares;
  /** Share of stoic draws with rapportStart above 0.5 and above 0.7. */
  stoicRapportAbove05: number;
  stoicRapportAbove07: number;
  /** Share of draws that lie (with at least one lie-eligible fact; the rule's p does not depend on the candidates). */
  lieRate: number;
  /** Style and disclosure shares per research 10 preset (`presetN` draws each, row 0). */
  presets: Record<string, { style: Shares; disclosure: Shares }>;
}

/**
 * Population draws: OCEAN from the (seed, row) stream as in the pipeline, seeds 0..n-1, row = seed mod 6.
 * @param version Mapping version.
 * @param n Number of draws.
 * @returns Draws with seed and row.
 */
export function populationDraws(version: BehaviourMapVersion, n: number): { seed: number; row: number; ocean: SampledOcean; b: SampledBehaviour }[] {
  return Array.from({ length: n }, (_, seed) => {
    const row = seed % 6;
    const ocean = sampleOcean(seed, row);
    return { seed, row, ocean, b: sampleBehaviour(ocean, seed, row, DEFAULT_GAIN, version) };
  });
}

/**
 * Statistics of a mapping version.
 * @param version Mapping version.
 * @param n Population draws (default 20000, the #163 review sample).
 * @param presetN Draws per preset (default 2000).
 * @param lieRule Lie rule for the lie rate (default: the one calibrated for `version`, {@link LIE_RULE_FOR_MAP}; #163).
 * @returns The statistics.
 */
export function behaviourStats(version: BehaviourMapVersion, n = 20000, presetN = 2000, lieRule: LieRuleVersion = LIE_RULE_FOR_MAP[version]): BehaviourStats {
  const pop = populationDraws(version, n);
  const stoic = pop.filter((d) => d.b.style === "stoic_minimiser");
  const cand = [{ factId: "F-x", topic: "smoking" }];
  const lies = pop.filter((d) => decideLie({ ocean: d.ocean, behaviour: d.b, seed: d.seed, row: d.row, candidates: cand, rule: lieRule }).factId !== undefined).length;
  const share = (k: number, of: number): number => (of ? Math.round((k / of) * 1000) / 1000 : 0);
  const presets: BehaviourStats["presets"] = {};
  for (const [name, o] of Object.entries(PRESETS)) {
    const d = Array.from({ length: presetN }, (_, s) => sampleBehaviour(o, s, 0, DEFAULT_GAIN, version));
    presets[name] = { style: shares(d.map((b) => b.style)), disclosure: shares(d.map((b) => b.disclosurePolicy)) };
  }
  return {
    version,
    lieRule,
    n,
    style: shares(pop.map((d) => d.b.style)),
    disclosure: shares(pop.map((d) => d.b.disclosurePolicy)),
    verbosity: shares(pop.map((d) => d.b.verbosity)),
    stoicRapportAbove05: share(stoic.filter((d) => d.b.rapportStart > 0.5).length, stoic.length),
    stoicRapportAbove07: share(stoic.filter((d) => d.b.rapportStart > 0.7).length, stoic.length),
    lieRate: share(lies, n),
    presets,
  };
}

/**
 * Fit the @2 style intercepts so the population base rates match {@link STYLE_TARGETS_V2} (multiplicative update on
 * fixed noise, common random numbers). Run it after changing the @2 style weights and paste the result into
 * `STYLE_INTERCEPTS_V2` (a version bump if the cached cases used @2).
 * @param n Population draws (default 20000).
 * @param rounds Update rounds (default 60).
 * @returns Intercepts rounded to 0.01, mean of the marked labels shifted to 0.
 */
export function fitStyleIntercepts(n = 20000, rounds = 60): Record<SampledBehaviour["style"], number> {
  const draws = Array.from({ length: n }, (_, seed) => {
    const row = seed % 6;
    const ocean = sampleOcean(seed, row);
    const r = rowSubstream(seed, row, "fit");
    return { ocean, coin: r.next(), noise: STYLES.map(() => 0.5 * r.normal()), forced: extremeStyle(ocean) };
  });
  const b = Object.fromEntries(STYLES.map((s) => [s, 0])) as Record<SampledBehaviour["style"], number>;
  for (let k = 0; k < rounds; k++) {
    const count = Object.fromEntries(STYLES.map((s) => [s, 0])) as Record<SampledBehaviour["style"], number>;
    for (const d of draws) {
      const sc = styleScoresV2(d.ocean, DEFAULT_GAIN, b);
      let style = STYLES[0]!;
      let best = -Infinity;
      STYLES.forEach((s, i) => { const v = sc[s] + d.noise[i]!; if (v > best) { best = v; style = s; } });
      if (d.forced && d.coin < EXTREME_OVERRIDE_P) style = d.forced;
      count[style]++;
    }
    for (const s of STYLES) b[s] += 0.5 * Math.log(STYLE_TARGETS_V2[s] / Math.max(count[s] / n, 1e-4));
  }
  const marked = STYLES.filter((s) => s !== "neutral");
  const mean = marked.reduce((x, s) => x + b[s], 0) / marked.length;
  return Object.fromEntries(STYLES.map((s) => [s, Math.round((b[s] - mean) * 100) / 100])) as Record<SampledBehaviour["style"], number>;
}
