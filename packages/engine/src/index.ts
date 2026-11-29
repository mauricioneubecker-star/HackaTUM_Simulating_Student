/** @vip/engine entry point (T-CM2 owns; other tasks add their export lines, docs/build/README.md §3). */
// Value re-exports only: a type-only `export { X }` crashes under tsx. Each owner edits only its own slot.

// ── T-CM2 (#1) ──
export { createEngineFactory } from "./engine/factory.js";
export { defaultDeps } from "./engine/deps.js";
export { TemplateSpeaker } from "./engine/stubs.js";
export { findRepoRoot, loadEngineConfig } from "./engine/config.js";
export { createLlmClient, createLlmWarmupFor } from "./engine/llmClient.js";
export { FileCaseRepository } from "./cases/repository.js";
export { caseRepositoryFor, generatedCasesDir, readGeneratedCase, withGeneratedCases } from "./cases/generated.js";
export { toCaseSummary } from "./cases/summary.js";
export { validateCase, formatIssue } from "./cases/validate.js";
export { createTurnLogger } from "./log/turnLogger.js";
export { engineLabel, gitShortSha } from "./engine/engineLabel.js"; // #66 (MN): engine@<sha> in turn logs

// ── T-CM41 (#72): usage recording ──
export { createUsageRecorder, formatSpendLine, usageKindOf, withUsageRecording } from "./usage/index.js";

// ── T-CM6 (#5) ──
// T-CM6 S1.0: Encounter layer.
export { createEncounter, buildTurnLogLine, buildCaseDebug, pickSwitches, SWITCH_ALLOWLIST, buildWithheld } from "./encounter/index.js";

// ── #77 (LM, OD-10): diagnostic orders ──
export { indicationFor, lookupDiagnostic } from "./diagnostics/lookup.js";
// ── #133 (LM, D-LM4): image bank for X-ray / MRI results ──
export { IMAGE_BANK, IMAGE_BANK_ID_RE, imageBankEntry, normalStudy, diagnosticImage, type ImageBankEntry } from "./diagnostics/imageBank.js";
export { orderSpeechFromEnv } from "./encounter/index.js"; // #135: kill switch ORDER_SPEECH for orders from speech

// ── T-CM3 (#2) ──
export { personaDeps } from "./persona/deps.js";
export { personaFactory } from "./persona/index.js";
export { PERSONALITY_PRESETS, PERSONALITY_PRESET_NAMES, clampOcean, clampOceanScore, isPersonalityPreset, OCEAN_MIN, OCEAN_MAX } from "./persona/personalityPresets.js"; // #203 (MN): Case lab personality designer
export { oceanTraitLines } from "./persona/ocean.js";
export { analyzeSync } from "./director/analyzer.js"; // #213: the voice agent picks its thinking sound from the same topic / act rules
export { createAffectModel, voiceStyler, MIN_CUE_INTENSITY, VOICE_ANCHOR, readZone } from "./affect/index.js";
export type { Zone } from "./affect/zone.js"; // #189: the avatar cue floor
export { createMarkupParser } from "./speaker/markupParser.js";
export { createLlmSpeaker } from "./speaker/llmSpeaker.js";
export { renderSpeakerPrompt } from "./speaker/renderSpeakerPrompt.js";
export { buildActorMonitorView, checkActorText, ACTOR_EVENT } from "./speaker/actorMonitor.js";
export { createOpenAiLlmClient, FakeLlmClient, createReplayLlmClient, createLlmClientFor, modelParams } from "./llm/index.js";
// ── #83: LLM latency levers (keep-alive pool, connection warm-up) ──
export { createLlmWarmup, warmupEnabledFromEnv, keepAliveMsFromEnv, type LlmWarmup } from "./llm/index.js";
// ── T-CM11 (#15): createBrain ──
export { buildBrainMessages, BrainDecisionSchema, parseBrainDecision, BrainError, createBrain } from "./brain/index.js";

// ── T-CM14 (#22): checklist debrief ──
export { deriveReferencePath, buildDebrief, renderDebriefMarkdown, CHECKLIST_KINDS } from "./debrief/index.js";
// ── #140: learning objectives over the debrief and the score card ──
export { evaluateObjectives, normalizeObjectives, hasStructuredObjectives, objectiveCoverage } from "./debrief/index.js";
export type { ObjectiveCoverage } from "./debrief/index.js";
// ── T-CM7 (#6): consistency check v1 (types: import from "./eval/types.js") ──
export {
  checkTurn,
  checkSession,
  contextFromCase,
  JARGON_TERMS,
  LAY_ALLOW_LIST,
  OUT_OF_ROLE_PATTERNS,
  countSentences,
  splitSentences,
  findJargon,
  findOutOfRole,
  runEval,
  parseTurnLog,
  summarizeByPersona,
  renderMarkdown,
  sessionObjectives,
  summarizeObjectives,
  renderObjectives,
  replay,
  loadEvalScripts,
  EvalScriptSchema,
  CHECK_KINDS,
} from "./eval/index.js";
// ── T-MN9 (#119): score card ──
export { buildScoreCard, renderScoreMarkdown } from "./debrief/index.js";
export type { ScoreCard } from "./debrief/index.js";

// ── #205 (MN): scripted student built from any case ──
export { buildScriptedStudent, TOPIC_PHRASES, SCRIPT_PHRASES, SCRIPT_MAX_LINES } from "./scripted/scriptedStudent.js";

// ── #220 (T-CM116): appearance by demographics ──
export * from "./appearance/index.js";
