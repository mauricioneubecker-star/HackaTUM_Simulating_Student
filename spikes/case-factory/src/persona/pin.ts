/**
 * Personality pin (#219, T-CM115): a persona's OCEAN and behaviour can be fixed from outside (a named persona's, a preset's or
 * custom scores) instead of drawn from the seed. The pin enters the pipeline BEFORE binding (the persona stage uses it), so the
 * lie decision, the gates and the wording are all written for the pinned personality. It is part of the case id (a hash suffix) and,
 * because the OCEAN and behaviour appear in the enrichment and binding prompts, of every cache key. The drawn path has no
 * override at all, so existing cache keys and case ids do not change.
 */
import { fnv1a } from "./prng.js";
import { sampleBehaviour, type SampledBehaviour, type SampledOcean } from "./sample.js";

/** A resolved personality that replaces the drawn one. */
export interface PersonalityOverride {
  ocean: SampledOcean;
  behaviour: SampledBehaviour;
}

/**
 * Round and clamp one OCEAN score to the T-score range the designer allows.
 * @param n Raw score.
 * @returns Integer in 20..80.
 */
function tScore(n: number): number {
  return Math.round(Math.min(80, Math.max(20, n)));
}

/**
 * Override from custom OCEAN scores: scores are clamped, the behaviour is derived from them like a drawn persona's.
 * @param ocean Requested scores.
 * @param seed Run seed (noise of the behaviour mapping).
 * @param row Dataset row index (noise of the behaviour mapping).
 * @returns The override.
 */
export function overrideFromOcean(ocean: SampledOcean, seed: number, row: number): PersonalityOverride {
  const clamped: SampledOcean = { O: tScore(ocean.O), C: tScore(ocean.C), E: tScore(ocean.E), A: tScore(ocean.A), N: tScore(ocean.N) };
  return { ocean: clamped, behaviour: sampleBehaviour(clamped, seed, row) };
}

/**
 * Case id of a run: the plain id for a drawn personality, the id plus a stable `-o<hash>` suffix for a pinned one, so a pinned
 * personality never shares a case file (or a replay entry) with the drawn one.
 * @param baseId Plain case id (`gen-<disease>-r<row>-s<seed>`).
 * @param override The pin, if any.
 * @returns The id.
 */
export function pinnedCaseId(baseId: string, override?: PersonalityOverride): string {
  if (!override) return baseId;
  const { ocean: o, behaviour: b } = override;
  const h = fnv1a(JSON.stringify([o.O, o.C, o.E, o.A, o.N, b.style, b.verbosity, b.disclosurePolicy, b.rapportStart])).toString(16).padStart(8, "0");
  return `${baseId}-o${h}`;
}
