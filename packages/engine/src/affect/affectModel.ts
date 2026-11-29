/**
 * AffectModel (T-CM3 S1.2, brief §4.2 + S1.4c appraisal). Explicit, deterministic, no LLM, no randomness.
 * All values stay in [0,1].
 */
import { APPRAISAL_MAX_DELTA, APPRAISAL_RAPPORT_MAX_DELTA, SLOW_MOOD_STEP } from "@vip/shared";
import type {
  AffectModel,
  AffectSnapshot,
  AffectState,
  FactRelease,
  IceRelease,
  PersonaProfile,
  TurnAnalysis,
} from "@vip/shared";
import { STYLE_PRESETS, inferStyle } from "../persona/presets.js";
import type { PersonaStyle, StylePreset } from "../persona/presets.js";
import { deriveLabel } from "./label.js";
import type { AffectDims } from "./label.js";

/** Dimension keys plus rapport. */
type Key = keyof AffectDims | "rapport";
const DIMS: ReadonlyArray<keyof AffectDims> = ["anxiety", "irritation", "sadness", "pain", "embarrassment"];

/**
 * Embarrassment's decay rate toward its target per turn (short-lived shame, every style). The other dimensions decay
 * at the style's `dynamics.decay` (#166; was 0.25 for everyone).
 */
const DECAY_EMBARRASSMENT = 0.5;

/**
 * Clamps to [0,1].
 * @param x Value.
 * @returns Clamped value (NaN becomes 0).
 */
function unit(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/**
 * Clamps a delta to ±max.
 * @param x Delta.
 * @param max Bound.
 * @returns Clamped delta (non-finite becomes 0).
 */
function bound(x: number, max: number): number {
  return Number.isFinite(x) ? Math.min(max, Math.max(-max, x)) : 0;
}

/**
 * Creates the affect model for one persona.
 * @param profile Persona profile (baseline affect and rapport, style inferred from baseline and timing).
 * @param presets Style presets (default {@link STYLE_PRESETS}); an override seam for the offline calibration tool
 *   (`scripts/persona-calibration.ts --preset`, #193). The engine always uses the default.
 * @returns The AffectModel; pure functions of (prev, input).
 */
export function createAffectModel(
  profile: PersonaProfile,
  presets: Readonly<Record<PersonaStyle, StylePreset>> = STYLE_PRESETS,
): AffectModel {
  const base = profile.baselineAffect;
  const style: PersonaStyle = profile.style ?? inferStyle(base, profile.timing.minEndpointingMs);
  const { expressiveness, dynamics, empathyRapportGain = 1 } = presets[style];
  // #166: decay goes toward this target. #159 (arm E) may later pass a slow-brain anchor here; renderers keep reading
  // zones against the FIXED `profile.baselineAffect` (zone.ts), so moving the target changes no zone.
  const target: AffectDims = base;
  const impatient = style === "impatient";
  const anxious = style === "anxious";
  const distrustful = style === "distrustful";

  /**
   * Assembles a snapshot with derived label and intensity.
   * @param dims Dimensions.
   * @param rapport Rapport.
   * @returns Snapshot, all values clamped.
   */
  function finish(dims: AffectDims, rapport: number): AffectSnapshot {
    const d: AffectDims = {
      anxiety: unit(dims.anxiety),
      irritation: unit(dims.irritation),
      sadness: unit(dims.sadness),
      pain: unit(dims.pain),
      embarrassment: unit(dims.embarrassment),
    };
    const affect: AffectState = { ...d, ...deriveLabel(d, expressiveness) };
    return { rapport: unit(rapport), affect };
  }

  return {
    onStudentTurn(prev: AffectSnapshot, analysis: TurnAnalysis, ctx: Parameters<AffectModel["onStudentTurn"]>[2]) {
      // 1. decay toward baseline
      const dims = {} as Record<keyof AffectDims, number>;
      for (const k of DIMS) {
        const rate = k === "embarrassment" ? DECAY_EMBARRASSMENT : dynamics.decay;
        dims[k] = prev.affect[k] + rate * (target[k] - prev.affect[k]);
      }
      // 2. rule signals as deltas
      const delta: Record<Key, number> = {
        anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, rapport: 0,
      };
      const acts = new Set(analysis.acts);
      if (acts.has("empathy_statement")) {
        delta.rapport += 0.08 * empathyRapportGain; // #193: was (distrustful ? 0.6 : anxious ? 1.3 : 1), now preset data
        delta.anxiety -= 0.08;
      }
      if (acts.has("reassurance")) {
        delta.anxiety -= anxious ? 0.12 : 0.04;
        delta.rapport += 0.03;
      }
      if (acts.has("open_question") || acts.has("greeting")) delta.rapport += 0.02;
      if (acts.has("small_talk")) {
        if (style === "verbose" || style === "withdrawn") delta.rapport += 0.03;
        if (impatient) delta.irritation += 0.05;
      }
      if (acts.has("jargon")) {
        delta.irritation += impatient ? 0.12 : 0.08;
        delta.rapport -= 0.03;
        if (anxious) delta.anxiety += 0.05;
      }
      if (acts.has("repeat_question")) delta.irritation += impatient ? 0.15 : 0.1;
      if (acts.has("multi_question")) delta.irritation += impatient ? 0.075 : 0.05;
      if (acts.has("unclear")) delta.irritation += 0.03;
      if (ctx.studentInterrupted) {
        delta.irritation += 0.1;
        delta.rapport -= 0.04;
      }
      if (acts.has("summary") || acts.has("closing")) delta.anxiety -= 0.05;
      // 3. appraisal (clamped per dimension; rapport tighter, T-CM22). The cap is symmetric (+-0.1) on purpose. NOTE:
      // it only slows rapport; the "flattery ladder blocked" acceptance (#31) still needs `SessionState.gateRapport`
      // (other owner): P-worrier at 0.55 can pass a 0.6 gate with one flattery turn (+0.1)., then total per-turn move clamped
      const deltas = analysis.appraisal?.deltas;
      if (deltas) {
        for (const k of [...DIMS, "rapport"] as Key[]) {
          const v = deltas[k];
          if (v !== undefined) delta[k] += bound(v, k === "rapport" ? APPRAISAL_RAPPORT_MAX_DELTA : APPRAISAL_MAX_DELTA);
        }
      }
      // #166: the style's gain scales the dimensions' move (not rapport) before the per-turn clamp.
      for (const k of DIMS) delta[k] *= dynamics.gain;
      // 4. slow brain (#105): drift towards its target by at most SLOW_MOOD_STEP per turn and dimension (the step is
      // bounded by the remaining distance, so one step never overshoots the target); added to the delta AFTER the
      // style gain (#166: gain scales the student's turn, not the slow brain's drift), so the per-turn clamp below
      // still bounds the total move (single writer: this model).
      const slowTarget = ctx.moodTarget;
      if (slowTarget) {
        for (const k of DIMS) {
          const t = slowTarget[k];
          if (t !== undefined && Number.isFinite(t)) delta[k] += bound(unit(t) - dims[k], SLOW_MOOD_STEP);
        }
      }
      for (const k of DIMS) dims[k] += bound(delta[k], APPRAISAL_MAX_DELTA);
      return finish(dims, prev.rapport + bound(delta.rapport, APPRAISAL_MAX_DELTA));
    },

    onReleases(prev: AffectSnapshot, releases: FactRelease[], iceReleases: IceRelease[] = []) {
      const dims: AffectDims = {
        anxiety: prev.affect.anxiety,
        irritation: prev.affect.irritation,
        sadness: prev.affect.sadness,
        pain: prev.affect.pain,
        embarrassment: prev.affect.embarrassment,
      };
      // #166: no style gain here: these react to what is disclosed (a caught lie must still outweigh worry).
      for (const r of releases) {
        if (r.toStage === "corrected") {
          dims.embarrassment += 0.5;
          if (distrustful) dims.irritation += 0.1;
        } else if (/rapport/.test(r.because)) {
          dims.anxiety += 0.1;
        }
      }
      for (const ice of iceReleases) {
        if (ice.type === "concern") {
          dims.sadness += 0.1;
          dims.anxiety += 0.05;
        }
      }
      return finish(dims, prev.rapport);
    },
  };
}
