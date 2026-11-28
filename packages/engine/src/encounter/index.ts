/** Encounter layer (T-CM6 S1.0): transport-free session orchestration + turn-log line builder. */
export { createEncounter } from "./createEncounter.js";
export { buildTurnLogLine } from "./buildTurnLogLine.js";
export { assembleTurnLatency, hasCompleteSentence, type AssembleLatencyInput, type StreamTimes } from "./latency.js";
export { buildCaseDebug } from "./caseDebug.js";
export { pickSwitches, SWITCH_ALLOWLIST } from "./switches.js";
export { orderSpeechFromEnv } from "./switches.js"; // #135
export { buildWithheld } from "./withheld.js";
