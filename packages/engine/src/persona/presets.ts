/**
 * Style presets (T-CM3 S1.1, brief §4.1): one entry per `behaviour.style`. Values are starting points, tune by
 * listening. Pure data; no randomness.
 */
import type { MvpBehaviour, TurnTimingProfile, Unit } from "@vip/shared";

/** One `behaviour.style` of a persona. */
export type PersonaStyle = MvpBehaviour["style"];

/** Everything a style contributes to a PersonaProfile and to the affect model. */
export interface StylePreset {
  /** Baseline anxiety / irritation / sadness. */
  baseline: { anxiety: Unit; irritation: Unit; sadness: Unit };
  /** Scales how strongly the mood shows (label intensity). */
  expressiveness: number;
  /** TTS speed multiplier before clamping. */
  speed: number;
  timing: TurnTimingProfile;
  /** Short delivery phrase for `VoiceProfile.baseInstructions`. */
  delivery: string;
  /** Speaker prompt lines for this style (before disclosure-policy lines and persona `rules.do`). */
  rules: string[];
}

/** Presets per style. */
export const STYLE_PRESETS: Readonly<Record<PersonaStyle, StylePreset>> = {
  neutral: {
    baseline: { anxiety: 0.2, irritation: 0.1, sadness: 0.1 },
    expressiveness: 1.0,
    speed: 1.0,
    timing: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
    delivery: "calm, natural pace",
    rules: ["Speak in a relaxed, everyday way."],
  },
  anxious: {
    baseline: { anxiety: 0.6, irritation: 0.1, sadness: 0.2 },
    expressiveness: 1.1,
    speed: 1.05,
    timing: { minInterruptionMs: 400, minEndpointingMs: 400, maxEndpointingMs: 2500 },
    delivery: "slightly hurried, a little tense",
    rules: ["Sound worried; voice your fears out loud.", "Seek reassurance in small ways."],
  },
  distrustful: {
    baseline: { anxiety: 0.3, irritation: 0.35, sadness: 0.1 },
    expressiveness: 0.8,
    speed: 1.0,
    timing: { minInterruptionMs: 600, minEndpointingMs: 600, maxEndpointingMs: 3000 },
    delivery: "measured, a bit guarded",
    rules: ["Be wary of the student's motives; ask why they want to know.", "Warm up only slowly."],
  },
  impatient: {
    baseline: { anxiety: 0.2, irritation: 0.45, sadness: 0.05 },
    expressiveness: 1.0,
    speed: 1.1,
    timing: { minInterruptionMs: 450, minEndpointingMs: 300, maxEndpointingMs: 1500 },
    delivery: "brisk, clipped",
    rules: ["Show that you are short on time.", "Get annoyed by long or repeated questions."],
  },
  stoic_minimiser: {
    baseline: { anxiety: 0.35, irritation: 0.2, sadness: 0.1 },
    expressiveness: 0.5,
    speed: 0.95,
    timing: { minInterruptionMs: 500, minEndpointingMs: 600, maxEndpointingMs: 3000 },
    delivery: "flat, understated, matter-of-fact",
    rules: ["Play symptoms down ('it's probably nothing')."],
  },
  verbose: {
    baseline: { anxiety: 0.25, irritation: 0.05, sadness: 0.1 },
    expressiveness: 1.1,
    speed: 1.05,
    timing: { minInterruptionMs: 700, minEndpointingMs: 500, maxEndpointingMs: 3000 },
    delivery: "warm, talkative, lively",
    rules: ["Add small asides and stories, but stay within the sentence limit."],
  },
  withdrawn: {
    baseline: { anxiety: 0.3, irritation: 0.1, sadness: 0.45 },
    expressiveness: 0.6,
    speed: 0.9,
    timing: { minInterruptionMs: 600, minEndpointingMs: 900, maxEndpointingMs: 4000 },
    delivery: "quiet, tired, slow",
    rules: ["Answer quietly and sparsely; leave pauses."],
  },
};

/** Style-agnostic lines per `behaviour.disclosurePolicy`. */
export const POLICY_RULES: Readonly<Record<string, string>> = {
  open: "Answer readily.",
  minimising: "Make things sound smaller than they are, but never deny a fact you are given.",
  guarded: "Answer only what is asked; do not volunteer extra.",
  concealing: "Give the minimum; make the student ask again.",
};

/** Hard sentence cap per `behaviour.verbosity`. */
export const MAX_SENTENCES: Readonly<Record<string, number>> = { terse: 2, average: 3, chatty: 4 };

/**
 * Finds the preset closest to a baseline (used by the affect model, which only sees the PersonaProfile).
 * @param baseline Baseline anxiety / irritation / sadness (disclosure offsets are tolerated).
 * @param minEndpointingMs Tie-breaker from the timing profile.
 * @returns The nearest style.
 */
export function inferStyle(
  baseline: { anxiety: number; irritation: number; sadness: number },
  minEndpointingMs: number,
): PersonaStyle {
  let best: PersonaStyle = "neutral";
  let bestD = Infinity;
  for (const [style, p] of Object.entries(STYLE_PRESETS) as [PersonaStyle, StylePreset][]) {
    const d =
      Math.abs(p.baseline.anxiety - baseline.anxiety) +
      Math.abs(p.baseline.irritation - baseline.irritation) +
      Math.abs(p.baseline.sadness - baseline.sadness) +
      Math.abs(p.timing.minEndpointingMs - minEndpointingMs) / 10000;
    if (d < bestD) {
      bestD = d;
      best = style;
    }
  }
  return best;
}
