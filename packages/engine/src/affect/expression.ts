/**
 * Positive and reactive emotion cues (#95, D-RM2 / D-CM51). The affect model only has negative dimensions, so on its
 * own it produces `neutral`, `concerned`, `angry`, `sad` and `distressed`. This step picks one of the positive Anam
 * cues for a turn from what happened in it: the student's acts, the brain's stage intent, rapport and the persona
 * style. Deterministic, no LLM call, no new state.
 *
 * Rule of precedence: a negative feeling always wins. A cue is chosen only when the derived label is `neutral`
 * (every negative dimension below LABEL_THRESHOLD), so a patient in pain or worried never shows `happy`.
 * `supportive` is not produced: comforting someone is the clinician's role, not the patient's.
 *
 * #157 (D-CM64, RM's option (b) with the review's guardrails). When the engine passes the persona's FIXED baseline,
 * "no negative feeling" means "at their own normal" instead of "below 0.3" (most personas rest above 0.3, so only the
 * calm verbose persona ever lit up):
 * - gate (`atEase`): every negative dimension ≤ baseline + BASELINE_MARGIN, pain not above its baseline (pain wins
 *   only then), and none rose this turn to above its baseline;
 * - each style may only show the cues of its `STYLE_PRESETS[style].cues` list (replaces a baseline threshold);
 * - ambient cues (warm / happy / curious) at most once per AMBIENT_COOLDOWN_TURNS; event cues (surprised, the joke's
 *   playful / laughter) always fire;
 * - intensity = POSITIVE_CUE_INTENSITY × the style's expressiveness, at least MIN_CUE_INTENSITY.
 * Without a baseline the old rule (label `neutral`) applies, so other callers behave as before.
 */
import type { AffectState, EmotionLabel, StageIntent, StudentAct } from "@vip/shared";
import { STYLE_PRESETS, type PersonaStyle } from "../persona/presets.js";
import { AFFECT_DIMS, type AffectDimsOf } from "./zone.js";

/** Intensity of a chosen cue at expressiveness 1 (voiced as "mid" after VOICE_GAIN; a clear but not exaggerated face). */
export const POSITIVE_CUE_INTENSITY = 0.4;
/** #157: floor of a cue's intensity (a stoic's 0.4 × 0.5 still shows). */
export const MIN_CUE_INTENSITY = 0.2;
/** Rapport from which empathy or reassurance makes the patient visibly warm. */
export const WARM_RAPPORT_MIN = 0.55;
/** #157: how far above its baseline a dimension may sit and still count as the patient's normal. */
export const BASELINE_MARGIN = 0.05;
/** #157: a rise smaller than this is float noise, not "rose this turn". */
export const RISE_EPSILON = 0.005;
/** #157: an ambient cue (warm / happy / curious) shows at most once in this many turns. */
export const AMBIENT_COOLDOWN_TURNS = 3;
/** #157: cues that reflect the conversation's mood; the cooldown applies to these only. */
export const AMBIENT_CUES: ReadonlySet<EmotionLabel> = new Set(["warm", "happy", "curious"]);
/** #157: the allowed-cue list when the style is unknown (the neutral style's). */
const DEFAULT_CUES = STYLE_PRESETS.neutral.cues;

/** What the cue step looks at for one turn. */
export interface CueContext {
  /** The guarded analysis' student acts of this turn. */
  acts: readonly StudentAct[];
  /** The brain's guarded stage intent, if a direction was kept. */
  intent?: StageIntent | undefined;
  /** Rapport after the turn. */
  rapport: number;
  /** Persona style: its allowed-cue list and expressiveness (#157; verbose personas laugh and light up more readily). */
  style?: PersonaStyle | undefined;
  /** #157: the persona's FIXED baseline dimensions; without it only a `neutral` label allows a cue (old rule). */
  baseline?: AffectDimsOf | undefined;
  /** #157: the dimensions before this turn; a rise since then blocks a cue. */
  previous?: AffectDimsOf | undefined;
  /** #157: turns since the last ambient cue (undefined = none yet); below AMBIENT_COOLDOWN_TURNS blocks ambient cues. */
  turnsSinceAmbientCue?: number | undefined;
}

/**
 * #157 gate: is the patient at their own normal, so a positive cue may show?
 * @param affect Affect after the turn.
 * @param ctx Baseline and previous dimensions.
 * @returns Without a baseline: label is `neutral` (old rule). With one: pain is not above its baseline, every
 *   dimension is ≤ baseline + BASELINE_MARGIN, and none rose this turn to above its baseline (a dimension drifting
 *   back up toward the baseline from below is decay, not an upset).
 */
export function atEase(affect: AffectState, ctx: Pick<CueContext, "baseline" | "previous">): boolean {
  const { baseline, previous } = ctx;
  if (!baseline) return affect.label === "neutral";
  if (affect.pain > baseline.pain + RISE_EPSILON) return false; // pain wins when above its baseline
  return AFFECT_DIMS.every((d) => {
    if (affect[d] > baseline[d] + BASELINE_MARGIN) return false;
    const rose = previous !== undefined && affect[d] - previous[d] > RISE_EPSILON;
    return !(rose && affect[d] > baseline[d] + RISE_EPSILON);
  });
}

/**
 * The positive cue of a turn, if any.
 * @param ctx Acts, intent, rapport, style, cooldown.
 * @returns Label or undefined (first matching rule whose cue the style allows wins, #157):
 *   brain intent `joke` → `laughter` / `playful` (whichever the style allows, laughter first);
 *   student points out a discrepancy → `surprised`;
 *   empathy or reassurance at rapport ≥ WARM_RAPPORT_MIN → `warm`;
 *   greeting or small talk → `happy`;
 *   student summary → `curious` (listening closely to what the doctor makes of it).
 *   Ambient cues (warm / happy / curious) are skipped inside the cooldown.
 */
export function positiveCue(ctx: CueContext): EmotionLabel | undefined {
  const acts = new Set(ctx.acts);
  const allowed = new Set<EmotionLabel>(ctx.style ? STYLE_PRESETS[ctx.style].cues : DEFAULT_CUES);
  const cooling = ctx.turnsSinceAmbientCue !== undefined && ctx.turnsSinceAmbientCue < AMBIENT_COOLDOWN_TURNS;
  const candidates: EmotionLabel[] = [];
  if (ctx.intent === "joke") candidates.push("laughter", "playful");
  if (acts.has("points_out_discrepancy")) candidates.push("surprised");
  if ((acts.has("empathy_statement") || acts.has("reassurance")) && ctx.rapport >= WARM_RAPPORT_MIN) candidates.push("warm");
  if (acts.has("greeting") || acts.has("small_talk")) candidates.push("happy");
  if (acts.has("summary")) candidates.push("curious");
  return candidates.find((c) => allowed.has(c) && !(cooling && AMBIENT_CUES.has(c)));
}

/**
 * A cue's intensity (#157): POSITIVE_CUE_INTENSITY × the style's expressiveness, at least MIN_CUE_INTENSITY.
 * @param style Persona style (unknown → expressiveness 1).
 * @returns Intensity in [MIN_CUE_INTENSITY, 1].
 */
export function cueIntensity(style?: PersonaStyle): number {
  const e = style ? STYLE_PRESETS[style].expressiveness : 1;
  return Math.min(1, Math.max(MIN_CUE_INTENSITY, POSITIVE_CUE_INTENSITY * e));
}

/**
 * Apply the cue step to a turn's affect.
 * @param affect Affect after the turn (dimensions, derived label and intensity).
 * @param ctx Acts, intent, rapport, style; #157: baseline, previous dimensions, cooldown.
 * @returns The same object when the patient is not at ease (atEase) or no rule matches; else a copy with the cue as
 *   label and cueIntensity(style) as intensity (dimensions unchanged, so the next turn derives its label afresh).
 */
export function expressCue(affect: AffectState, ctx: CueContext): AffectState {
  if (!atEase(affect, ctx)) return affect;
  const cue = positiveCue(ctx);
  return cue ? { ...affect, label: cue, intensity: cueIntensity(ctx.style) } : affect;
}
