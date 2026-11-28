/** T-CM11 (#15): LLM brain of the Stage-1 Director. Value re-exports; import types from "./schema.js". */
export { BrainDecisionSchema, BrainError, parseBrainDecision } from "./schema.js";
export { buildBrainMessages, BRAIN_PREFIX_MAX_CHARS, neutraliseStudentText } from "./prompt.js";
export { createBrain, BRAIN_MAX_TOKENS, BRAIN_TEMPERATURE } from "./createBrain.js";
export {
  ADDRESSED_BY,
  APPRAISAL_KEYS,
  DEFLECTION_REASONS,
  LIE_ACTIONS,
  RELEASE_STAGES,
  STAGE_INTENTS,
  STUDENT_ACTS,
} from "./vocab.js";
