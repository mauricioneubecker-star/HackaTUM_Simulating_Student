/** Slow brain (#105): asynchronous plan every N turns, off the critical path. */
export { SlowBrain, SLOW_MAX_TOKENS, type SlowBrainOptions, type SlowResult, type SlowUsage } from "./slowBrain.js";
export { parseSlowPlan, SlowPlanSchema, SlowBrainError, EMPTY_PLAN_JSON, MOOD_KEYS, NOTE_MAX_CHARS, AVOID_PHRASES_MAX, IMPROVISED_MAX, type SlowPlan, type SlowBrainErrorCode } from "./schema.js";
export { buildSlowMessages, buildSlowTail, SLOW_SYSTEM_PROMPT, type SlowBrainInput, type AffectTrailEntry } from "./prompt.js";
export { mostRepeatedGrams, ANTI_REPEAT_MAX } from "./antiRepeat.js";
