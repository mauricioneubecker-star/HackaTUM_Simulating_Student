/**
 * Label and intensity derivation (T-CM3 S1.2, brief §4.2). Pure.
 */
import type { AffectState, EmotionLabel } from "@vip/shared";

/** The five mood dimensions. */
export type AffectDims = Pick<AffectState, "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment">;

/**
 * Label per dimension (#94, D-RM2 / D-CM51): the Anam cue that shows it. Anxiety and embarrassment both show as
 * `concerned` (Raffael's call); the speaker and voice tell them apart through `fineMood` (mood.ts).
 */
const LABEL_OF: ReadonlyArray<[keyof AffectDims, EmotionLabel]> = [
  ["anxiety", "concerned"],
  ["irritation", "angry"],
  ["sadness", "sad"],
  ["pain", "distressed"],
  ["embarrassment", "concerned"],
];

/** Dimensions below this value do not colour the label. */
export const LABEL_THRESHOLD = 0.3;

/**
 * Derives the coarse label and intensity from the dimensions.
 * @param dims The five dimensions, each in [0,1].
 * @param expressiveness Style multiplier on intensity (1 = neutral).
 * @returns `neutral` if every dimension is below 0.3, else the label of the strongest dimension (ties: first in
 *   anxiety, irritation, sadness, pain, embarrassment order); intensity = max dimension x expressiveness, in [0,1].
 */
export function deriveLabel(dims: AffectDims, expressiveness = 1): { label: EmotionLabel; intensity: number } {
  let label: EmotionLabel = "neutral";
  let max = 0;
  for (const [key, l] of LABEL_OF) {
    if (dims[key] > max) {
      max = dims[key];
      label = max >= LABEL_THRESHOLD ? l : "neutral";
    }
  }
  const intensity = Math.min(1, Math.max(0, max * expressiveness));
  return { label, intensity };
}
