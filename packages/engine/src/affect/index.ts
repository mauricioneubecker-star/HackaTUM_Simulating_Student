/** Affect module (T-CM3 S1.2). */
export { createAffectModel } from "./affectModel.js";
export { deriveLabel, LABEL_THRESHOLD } from "./label.js";
export type { AffectDims } from "./label.js";
export { fineMood } from "./mood.js";
export { expressCue, positiveCue, POSITIVE_CUE_INTENSITY, WARM_RAPPORT_MIN } from "./expression.js";
export type { CueContext } from "./expression.js";
export type { FineMood, NegativeMood } from "./mood.js";
export { voiceStyler, bandOf, MAX_INSTRUCTION_CHARS } from "./voiceStyler.js";
