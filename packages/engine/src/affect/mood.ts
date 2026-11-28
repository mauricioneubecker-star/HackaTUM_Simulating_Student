/**
 * Fine-grained mood for acting and voice (#94). Since D-RM2 / D-CM51 the {@link EmotionLabel} is the avatar's cue
 * (`concerned` covers both worry and embarrassment, `distressed` is pain). The Speaker prompt and the VoiceStyler still
 * need the finer distinction they had with the old labels, so they read it from the affect dimensions here. Pure.
 */
import type { AffectState, EmotionLabel } from "@vip/shared";

/** A negative mood the dimensions can carry (the pre-#94 label names, kept as acting/voice keys). */
export type NegativeMood = "anxious" | "irritated" | "sad" | "in_pain" | "embarrassed";

/** What the patient is acting this turn: a negative mood, a positive cue (#95) or neutral. */
export type FineMood =
  | "neutral"
  | NegativeMood
  | Extract<EmotionLabel, "happy" | "warm" | "playful" | "curious" | "supportive" | "surprised" | "laughter">;

/**
 * The fine mood of an affect state.
 * @param affect Affect with label and dimensions.
 * @returns `concerned` → `embarrassed` when embarrassment outweighs anxiety, else `anxious`; `angry` → `irritated`;
 *   `distressed` → `in_pain`; `sad` → `sad`; positive cues and `neutral` as they are.
 */
export function fineMood(affect: Pick<AffectState, "label"> & Partial<AffectState>): FineMood {
  switch (affect.label) {
    case "concerned":
      return (affect.embarrassment ?? 0) > (affect.anxiety ?? 0) ? "embarrassed" : "anxious";
    case "angry":
      return "irritated";
    case "distressed":
      return "in_pain";
    default:
      return affect.label;
  }
}
