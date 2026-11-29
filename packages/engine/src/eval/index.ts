/** T-CM7 consistency check v1: deterministic checks, session report, scripted replays. */
export { checkTurn, checkSession, contextFromCase } from "./checks.js";
export {
  JARGON_TERMS,
  LAY_ALLOW_LIST,
  OUT_OF_ROLE_PATTERNS,
  countSentences,
  splitSentences,
  findJargon,
  findOutOfRole,
} from "./lexicon.js";
export {
  runEval,
  parseTurnLog,
  parseLogFile,
  summarizeByPersona,
  renderMarkdown,
  sessionObjectives,
  summarizeObjectives,
  renderObjectives,
  renderLiesAndInvented,
  type ObjectiveSummary,
} from "./report.js";
export { lieCollapse, lieCollapseCounts, type LieCollapse } from "./lieCollapse.js";
export { inventedDetails, inventedByCategory, caseUnits, sentencesOf, uncoveredClaims, type InventedFinding, type InventedCategory, type CaseUnit } from "./invented.js";
export { replay, loadEvalScripts, EvalScriptSchema } from "./replay.js";
export { CHECK_KINDS } from "./types.js";
export { buildSummaryRow, appendSummaryRows, renderBySource, type SummaryRow } from "./summary.js";
