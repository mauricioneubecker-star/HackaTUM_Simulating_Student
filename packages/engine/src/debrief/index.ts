/** T-CM14 (#22): checklist debrief (engine part). */
export { deriveReferencePath } from "./referencePath.js";
export { buildDebrief } from "./buildDebrief.js";
export { renderDebriefMarkdown } from "./renderMarkdown.js";
export { parseTurnLog } from "./parseTurnLog.js";
export { CHECKLIST_KINDS } from "./types.js";
export { buildScoreCard, historyItems, MIN_TURNS, SCORE_NOTE } from "./score.js";
export { evaluateObjectives, hasStructuredObjectives, linkedItems, missReason, normalizeObjectives, objectiveCoverage } from "./objectives.js";
export type { MissReasonOptions, ObjectiveCoverage } from "./objectives.js";
export type { ScoreCard, CommunicationItem, MedicalScore, ScoreEvidence } from "./score.js";
export { renderScoreMarkdown } from "./renderScore.js";
