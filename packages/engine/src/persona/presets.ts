/**
 * Style presets (T-CM3 S1.1, brief §4.1): one entry per `behaviour.style`. Values are starting points, tune by
 * listening. Pure data; no randomness.
 */
import type { EmotionLabel, MvpBehaviour, TurnTimingProfile, Unit } from "@vip/shared";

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
  /**
   * Voice character (#75, MN): timbre, habits and how THIS kind of person lets emotion show, appended to
   * `VoiceProfile.baseInstructions`. Two patients with the same feeling should still sound different (a stoic goes
   * quieter and clipped where an anxious patient speeds up and rises). Timbre and manner only: no origin, no accent.
   */
  voiceCharacter: string;
  /**
   * Resting manner (#75, MN, after the listen check: only Linda sounded alive): how this person sounds when no strong
   * mood is on (affect label `neutral`, was `calm` before #94). The VoiceStyler then uses this instead of its generic calm line, which made
   * every calm persona sound the same polite way.
   */
  restingTone: string;
  /** Speaker prompt lines for this style (before disclosure-policy lines; persona `rules.do` is printed separately under Habits). */
  rules: string[];
  /**
   * Affect dynamics (#166, D-CM63): how this kind of person's mood moves, so arcs differ in shape, not only in level.
   * `gain` scales the per-turn move of the five negative dimensions from the student's turn (rule signals, brain
   * appraisal) before the per-turn clamp (release reactions such as a caught lie are not scaled); `decay` is the share of the distance back to the decay target closed per
   * turn (embarrassment keeps its own fast rate). Conservative values: gain 0.7–1.25, decay 0.15–0.35 (was 1 / 0.25 for
   * everyone). Rapport is not scaled (it gates disclosure).
   */
  dynamics: { gain: number; decay: number };
  /**
   * Positive / reactive Anam cues this kind of person shows (#157, D-CM64). Replaces a baseline threshold: the cue
   * step only picks cues from this list. `laughter` and `happy` are the verbose style's; a stoic keeps the dry
   * half-laugh (`playful`) on a joke. `supportive` is never listed (comforting is the clinician's role).
   */
  cues: readonly EmotionLabel[];
  /**
   * Multiplier on the rapport an `empathy_statement` adds in the affect model (#193, D-CM82; default 1). Data form of
   * the old hard-coded rule (distrustful ×0.6, anxious ×1.3). Rapport gates read `min(rapport, gateRapport)`, so this
   * shapes how fast a persona's gates open for an empathic student (`scripts/persona-calibration.ts --preset`).
   */
  empathyRapportGain?: number;
}

/** Presets per style. */
export const STYLE_PRESETS: Readonly<Record<PersonaStyle, StylePreset>> = {
  neutral: {
    baseline: { anxiety: 0.2, irritation: 0.1, sadness: 0.1 },
    expressiveness: 1.0,
    speed: 1.0,
    timing: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
    delivery: "calm, natural pace",
    voiceCharacter:
      "An ordinary, friendly voice with relaxed warmth; small natural ups and downs, a smile in the voice on light topics.",
    restingTone:
      "At rest: friendly and easy-going, a little smile in the voice, natural rises and falls, nothing rehearsed.",
    rules: ["Speak in a relaxed, everyday way."],
    dynamics: { gain: 1.0, decay: 0.25 }, // #166: the old shared values: the reference shape
    cues: ["warm", "curious", "surprised", "playful"], // #157
  },
  anxious: {
    baseline: { anxiety: 0.6, irritation: 0.1, sadness: 0.2 },
    expressiveness: 1.1,
    speed: 1.05,
    timing: { minInterruptionMs: 400, minEndpointingMs: 400, maxEndpointingMs: 2500 },
    delivery: "slightly hurried, a little tense",
    voiceCharacter:
      "A lighter, breathy voice that rises in pitch and speeds up when the fear comes back, words tumbling out, then catching; a small nervous laugh to cover worry; it softens and slows with relief when reassured.",
    restingTone:
      "At rest: never fully relaxed; a slightly quick, breathy pace, little rises at the ends of sentences, a quick nervous laugh here and there.",
    rules: ["Sound worried; voice your fears out loud.", "Seek reassurance in small ways."],
    dynamics: { gain: 1.1, decay: 0.2 }, // #166: reacts a bit more and worry lingers
    cues: ["warm", "curious", "surprised", "playful"], // #157
    empathyRapportGain: 1.3, // reassurance-seeking: empathy lands harder
  },
  distrustful: {
    baseline: { anxiety: 0.3, irritation: 0.35, sadness: 0.1 },
    expressiveness: 0.8,
    speed: 1.0,
    timing: { minInterruptionMs: 600, minEndpointingMs: 600, maxEndpointingMs: 3000 },
    delivery: "measured, a bit guarded",
    voiceCharacter:
      "A cool, careful voice; a short pause before answering, as if weighing the question; a sceptical edge when asked why; warmth shows only in single words once trust grows.",
    restingTone:
      "At rest: cool and precise, clipped consonants, a slight edge of suspicion; a small pause before answering, and a sharper, rising tone when asking why.",
    rules: ["Be wary of the student's motives; ask why they want to know.", "Warm up only slowly."],
    dynamics: { gain: 0.9, decay: 0.2 }, // #166: guarded: smaller moves that linger; no joking
    cues: ["warm", "curious", "surprised"], // #157
    empathyRapportGain: 0.6, // warms up only slowly
  },
  impatient: {
    baseline: { anxiety: 0.2, irritation: 0.45, sadness: 0.05 },
    expressiveness: 1.0,
    speed: 1.1,
    timing: { minInterruptionMs: 450, minEndpointingMs: 300, maxEndpointingMs: 1500 },
    delivery: "brisk, clipped",
    voiceCharacter:
      "A firm, brisk voice that hits the first word hard; an audible sigh and clipped endings when a question repeats; faster and flatter when annoyed.",
    restingTone:
      "At rest: brisk and pressed for time; fast, clipped words with hard stresses, audible short breaths out, as if checking the clock.",
    rules: ["Show that you are short on time.", "Get annoyed by long or repeated questions."],
    dynamics: { gain: 1.0, decay: 0.35 }, // #166: flares (own irritation multipliers above) and cools fast
    cues: ["warm", "curious", "surprised", "playful"], // #157
  },
  stoic_minimiser: {
    baseline: { anxiety: 0.35, irritation: 0.2, sadness: 0.1 },
    expressiveness: 0.5,
    speed: 0.95,
    timing: { minInterruptionMs: 500, minEndpointingMs: 600, maxEndpointingMs: 3000 },
    delivery: "dry, understated, a bit gruff", // #75: was "flat, understated, matter-of-fact" (read as monotone)
    voiceCharacter:
      "A low, slightly gravelly voice, dry and economical; a short humourless chuckle when brushing things off; worry shows not as fear but as going quieter, slower and clipped, with a heavy breath out before admitting something.",
    restingTone:
      "At rest: gruff and laconic, low energy but not dull; words dropped casually, a dry half-laugh, a little shrug in the voice.",
    rules: ["Play symptoms down."],
    dynamics: { gain: 0.7, decay: 0.3 }, // #166: small moves, brushed off quickly; dry half-laugh, no beaming
    cues: ["warm", "surprised", "playful"], // #157
  },
  verbose: {
    baseline: { anxiety: 0.25, irritation: 0.05, sadness: 0.1 },
    expressiveness: 1.1,
    speed: 1.05,
    timing: { minInterruptionMs: 700, minEndpointingMs: 500, maxEndpointingMs: 3000 },
    delivery: "warm, talkative, lively",
    voiceCharacter:
      "A warm, animated voice with lots of melody; laughs easily and lifts on asides and little stories; when upset the chatter gets faster and higher, then trails off.",
    restingTone:
      "At rest: bright and sing-song, quick and lively, laughing at her own little asides, voice dancing up and down.",
    rules: ["Add small asides and stories, but stay within the sentence limit."],
    dynamics: { gain: 1.25, decay: 0.3 }, // #166: big visible swings that bounce back
    cues: ["happy", "laughter", "warm", "playful", "curious", "surprised"], // #157
  },
  withdrawn: {
    baseline: { anxiety: 0.3, irritation: 0.1, sadness: 0.45 },
    expressiveness: 0.6,
    speed: 0.9,
    timing: { minInterruptionMs: 600, minEndpointingMs: 900, maxEndpointingMs: 4000 },
    delivery: "quiet, tired, slow",
    voiceCharacter:
      "A soft, low, tired voice with little energy; long pauses and trailing endings; sadness shows as a thinner, wavering voice, rarely raised.",
    restingTone:
      "At rest: heavy and slow, a little mumbled, long sighs and pauses, sentences fading out at the end.",
    rules: ["Answer quietly and sparsely; leave pauses."],
    dynamics: { gain: 0.8, decay: 0.15 }, // #166: muted moves that stay for long
    cues: ["warm", "surprised"], // #157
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
