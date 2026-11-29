/** Affect module (T-CM3 S1.2). */
export { createAffectModel } from "./affectModel.js";
export { deriveLabel, LABEL_THRESHOLD } from "./label.js";
export type { AffectDims } from "./label.js";
export { fineMood } from "./mood.js";
export {
  expressCue,
  positiveCue,
  atEase,
  cueIntensity,
  POSITIVE_CUE_INTENSITY,
  MIN_CUE_INTENSITY,
  WARM_RAPPORT_MIN,
  BASELINE_MARGIN,
  AMBIENT_CUES,
  AMBIENT_COOLDOWN_TURNS,
} from "./expression.js";
export type { CueContext } from "./expression.js";
export type { FineMood, NegativeMood } from "./mood.js";
export { voiceStyler, bandOf, MAX_INSTRUCTION_CHARS, VOICE_ANCHOR } from "./voiceStyler.js";
// #166 (D-CM63): relative rendering against the fixed persona baseline.
export { zone, readZone, renderAffect, undertone, ZONE_STIRRED, ZONE_STRONG, ZONE_RELIEVED } from "./zone.js";
export type { Zone, ZoneReading, RenderedAffect, RenderBand, AffectDimsOf } from "./zone.js";
