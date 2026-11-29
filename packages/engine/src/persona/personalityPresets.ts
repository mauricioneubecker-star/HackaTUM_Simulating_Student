/**
 * Personality presets of the Case lab designer (#203): the Level-3 `Personality.preset` names, each mapped to a concrete
 * behaviour (style, verbosity, disclosure policy, rapport start) and Big Five T-scores. Pure data plus a few helpers; the
 * engine reads the resulting `personality` exactly like an authored one (`ocean.ts`, `personaFactory`).
 */
import type { MvpBehaviour, Ocean } from "@vip/shared";

/** Preset names (the `Personality.preset` union of `@vip/shared`). */
export const PERSONALITY_PRESET_NAMES = ["neutral", "overanxious", "distrustful", "stoic_minimiser", "chatty", "impatient", "withdrawn"] as const;
export type PersonalityPresetName = (typeof PERSONALITY_PRESET_NAMES)[number];

/** One preset: a label for the UI, the behaviour and the OCEAN T-scores it stands for. */
export interface PersonalityPreset {
  label: string;
  hint: string;
  behaviour: MvpBehaviour;
  ocean: Ocean;
}

/** OCEAN T-score range of the case validator (rule R6). */
export const OCEAN_MIN = 20;
export const OCEAN_MAX = 80;

export const PERSONALITY_PRESETS: Record<PersonalityPresetName, PersonalityPreset> = {
  neutral: {
    label: "Neutral",
    hint: "Plain, cooperative, answers what is asked.",
    behaviour: { style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 },
    ocean: { O: 50, C: 50, E: 50, A: 52, N: 48 },
  },
  overanxious: {
    label: "Overanxious",
    hint: "Worries, asks for reassurance, may overstate.",
    behaviour: { style: "anxious", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.4 },
    ocean: { O: 45, C: 55, E: 55, A: 55, N: 75 },
  },
  distrustful: {
    label: "Distrustful",
    hint: "Doubts the doctor, holds back until trust grows.",
    behaviour: { style: "distrustful", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.2 },
    ocean: { O: 42, C: 55, E: 40, A: 25, N: 58 },
  },
  stoic_minimiser: {
    label: "Stoic minimiser",
    hint: "Plays symptoms down, rarely voices a fear.",
    behaviour: { style: "stoic_minimiser", verbosity: "terse", disclosurePolicy: "minimising", rapportStart: 0.4 },
    ocean: { O: 40, C: 55, E: 40, A: 50, N: 28 },
  },
  chatty: {
    label: "Chatty",
    hint: "Talks readily, adds asides and stories.",
    behaviour: { style: "verbose", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.6 },
    ocean: { O: 60, C: 38, E: 75, A: 62, N: 50 },
  },
  impatient: {
    label: "Impatient",
    hint: "Short answers, wants to get on with it.",
    behaviour: { style: "impatient", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.3 },
    ocean: { O: 48, C: 42, E: 58, A: 30, N: 55 },
  },
  withdrawn: {
    label: "Withdrawn",
    hint: "Quiet and reserved, volunteers little.",
    behaviour: { style: "withdrawn", verbosity: "terse", disclosurePolicy: "concealing", rapportStart: 0.3 },
    ocean: { O: 45, C: 50, E: 25, A: 50, N: 62 },
  },
};

/**
 * Clamp one OCEAN T-score to the validator range and round it.
 * @param v Raw value.
 * @returns Integer within 20-80.
 */
export function clampOceanScore(v: number): number {
  return Math.round(Math.min(OCEAN_MAX, Math.max(OCEAN_MIN, v)));
}

/**
 * Clamp a whole OCEAN profile.
 * @param o Raw profile.
 * @returns Profile with every score clamped.
 */
export function clampOcean(o: Ocean): Ocean {
  return { O: clampOceanScore(o.O), C: clampOceanScore(o.C), E: clampOceanScore(o.E), A: clampOceanScore(o.A), N: clampOceanScore(o.N) };
}

/**
 * Type guard for preset names.
 * @param name Any string.
 * @returns True when `name` is a preset.
 */
export function isPersonalityPreset(name: string): name is PersonalityPresetName {
  return (PERSONALITY_PRESET_NAMES as readonly string[]).includes(name);
}
