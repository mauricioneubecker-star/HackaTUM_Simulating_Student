/**
 * Positive and reactive emotion cues (#95, D-RM2 / D-CM51). The affect model only has negative dimensions, so on its
 * own it produces `neutral`, `concerned`, `angry`, `sad` and `distressed`. This step picks one of the positive Anam
 * cues for a turn from what happened in it: the student's acts, the brain's stage intent, rapport and the persona
 * style. Deterministic, no LLM call, no new state.
 *
 * Rule of precedence: a negative feeling wins. A cue is chosen when the derived label is `neutral` (every negative
 * dimension below LABEL_THRESHOLD) or, since #157 (D-MN6), when the patient is at their normal: every negative
 * dimension at most BASELINE_MARGIN above the persona's baseline and none rose this turn. Most personas start above
 * 0.3 (anxious 0.6, stoic 0.35, …), so without this only the calm verbose persona ever lit up. Pain stays absolute: a
 * patient in pain (pain ≥ LABEL_THRESHOLD) never shows a positive cue.
 * `supportive` is not produced: comforting someone is the clinician's role, not the patient's.
 */
import type { AffectState, EmotionLabel, StageIntent, StudentAct } from "@vip/shared";
import type { PersonaStyle } from "../persona/presets.js";
import { LABEL_THRESHOLD, type AffectDims } from "./label.js";

/** Intensity of a chosen cue (voiced as "mid" after VOICE_GAIN; a clear but not exaggerated face). */
export const POSITIVE_CUE_INTENSITY = 0.4;
/** Rapport from which empathy or reassurance makes the patient visibly warm. */
export const WARM_RAPPORT_MIN = 0.55;
/** How far above the persona baseline a dimension may sit and still count as "their normal" (#157). */
export const BASELINE_MARGIN = 0.05;
/** A dimension that rose more than this since the last turn blocks a cue (something upset the patient just now). */
export const RISE_EPSILON = 0.01;

const DIMS: ReadonlyArray<keyof AffectDims> = ["anxiety", "irritation", "sadness", "pain", "embarrassment"];

/** What the cue step looks at for one turn. */
export interface CueContext {
  /** The guarded analysis' student acts of this turn. */
  acts: readonly StudentAct[];
  /** The brain's guarded stage intent, if a direction was kept. */
  intent?: StageIntent | undefined;
  /** Rapport after the turn. */
  rapport: number;
  /** Persona style (verbose personas laugh and light up more readily). */
  style?: PersonaStyle | undefined;
  /** Persona baseline dimensions (#157); without it only a `neutral` label allows a cue. */
  baseline?: AffectDims | undefined;
  /** Dimensions before this turn (#157); a rise since then blocks a cue. */
  previous?: AffectDims | undefined;
}

/**
 * Whether the patient is calm enough for a positive cue this turn.
 * @param affect Affect after the turn.
 * @param ctx Baseline and previous dimensions (optional).
 * @returns True when the label is `neutral`, or when (with a baseline) pain is below LABEL_THRESHOLD, every
 *   dimension is ≤ baseline + BASELINE_MARGIN and none rose by more than RISE_EPSILON since `previous`.
 */
export function atEase(affect: AffectState, ctx: Pick<CueContext, "baseline" | "previous">): boolean {
  if (affect.label === "neutral") return true;
  const { baseline, previous } = ctx;
  if (!baseline || affect.pain >= LABEL_THRESHOLD) return false;
  return DIMS.every(
    (d) => affect[d] <= baseline[d] + BASELINE_MARGIN && (!previous || affect[d] - previous[d] <= RISE_EPSILON),
  );
}

/**
 * The positive cue of a turn, if any.
 * @param ctx Acts, intent, rapport, style.
 * @returns Label or undefined (first matching rule wins):
 *   brain intent `joke` → `laughter` (verbose) / `playful`;
 *   student points out a discrepancy → `surprised`;
 *   empathy or reassurance at rapport ≥ WARM_RAPPORT_MIN → `warm`;
 *   greeting or small talk with a verbose persona → `happy`;
 *   student summary → `curious` (listening closely to what the doctor makes of it).
 */
export function positiveCue(ctx: CueContext): EmotionLabel | undefined {
  const acts = new Set(ctx.acts);
  if (ctx.intent === "joke") return ctx.style === "verbose" ? "laughter" : "playful";
  if (acts.has("points_out_discrepancy")) return "surprised";
  if ((acts.has("empathy_statement") || acts.has("reassurance")) && ctx.rapport >= WARM_RAPPORT_MIN) return "warm";
  if ((acts.has("greeting") || acts.has("small_talk")) && ctx.style === "verbose") return "happy";
  if (acts.has("summary")) return "curious";
  return undefined;
}

/**
 * Apply the cue step to a turn's affect.
 * @param affect Affect after the turn (dimensions, derived label and intensity).
 * @param ctx Acts, intent, rapport, style, baseline and previous dimensions.
 * @returns The same object when the patient is not at ease (atEase) or no rule matches; else a copy with the cue as label and
 *   POSITIVE_CUE_INTENSITY as intensity (dimensions unchanged, so the next turn derives its label afresh).
 */
export function expressCue(affect: AffectState, ctx: CueContext): AffectState {
  if (!atEase(affect, ctx)) return affect;
  const cue = positiveCue(ctx);
  return cue ? { ...affect, label: cue, intensity: POSITIVE_CUE_INTENSITY } : affect;
}
