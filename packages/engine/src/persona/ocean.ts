/**
 * OCEAN persona traits as prompt text (#86, research 10/02). Pure. OCEAN is persona data, not affect: nothing here
 * reads or sets an emotion label. Values are Big Five T-scores (mean 50, SD 10, validated 20-80 by rule R6).
 */
import type { Ocean } from "@vip/shared";

type Dim = keyof Ocean;

/** Salience threshold: |T - 50| >= 12, i.e. 0.2 on the 0-1 scale of the T range 20-80. */
export const OCEAN_SALIENCE = 12;

/** Most lines a persona gets. */
export const OCEAN_MAX_LINES = 3;

interface TraitText {
  /** Behaviour line for the speaker (a trait shown through attitude, never an order for one turn). */
  line: string;
  /** Compact tag for the brain prompt. */
  tag: string;
}

const TRAITS: Record<Dim, { high: TraitText; low: TraitText }> = {
  N: {
    high: { line: "you worry easily and ask for reassurance", tag: "worries easily" },
    low: { line: "you stay outwardly composed and rarely voice a fear", tag: "rarely shows fear" },
  },
  E: {
    high: { line: "you chat readily and add little asides", tag: "talkative" },
    low: { line: "short answers, you don't volunteer small talk", tag: "reserved" },
  },
  A: {
    high: { line: "you are polite and tend to go along with the doctor", tag: "agreeable" },
    low: { line: "you push back on advice and doubt what you are told", tag: "sceptical of advice" },
  },
  C: {
    high: { line: "you are precise about times and amounts", tag: "precise about details" },
    low: { line: "you are vague about times and amounts", tag: "vague about details" },
  },
  O: {
    high: { line: "you are curious and ask how things work", tag: "curious" },
    low: { line: "you prefer plain, familiar explanations and are wary of new ideas", tag: "conventional" },
  },
};

/**
 * The salient traits of an OCEAN profile, strongest first, at most {@link OCEAN_MAX_LINES}.
 * @param ocean OCEAN T-scores, or undefined.
 * @returns Texts of the salient traits (empty when none or no ocean).
 */
function salientTraits(ocean: Partial<Ocean> | undefined): TraitText[] {
  if (!ocean) return [];
  const out: { dev: number; text: TraitText }[] = [];
  for (const dim of ["N", "E", "A", "C", "O"] as const) {
    const v = ocean[dim];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const dev = v - 50;
    if (Math.abs(dev) >= OCEAN_SALIENCE) out.push({ dev, text: TRAITS[dim][dev > 0 ? "high" : "low"] });
  }
  return out.sort((a, b) => Math.abs(b.dev) - Math.abs(a.dev)).slice(0, OCEAN_MAX_LINES).map((x) => x.text);
}

/**
 * Behaviour lines for the speaker prompt: salient OCEAN traits only, at most three, phrased as traits.
 * @param ocean OCEAN T-scores, or undefined.
 * @returns 0-3 short lines (no leading dash).
 */
export function oceanTraitLines(ocean: Partial<Ocean> | undefined): string[] {
  return salientTraits(ocean).map((t) => t.line);
}

/**
 * One compact personality line for the brain prompt, e.g. "Personality: reserved, sceptical of advice".
 * @param ocean OCEAN T-scores, or undefined.
 * @returns The line, or undefined when no trait is salient.
 */
export function oceanBrainLine(ocean: Partial<Ocean> | undefined): string | undefined {
  const tags = salientTraits(ocean).map((t) => t.tag);
  return tags.length ? `Personality: ${tags.join(", ")}.` : undefined;
}
