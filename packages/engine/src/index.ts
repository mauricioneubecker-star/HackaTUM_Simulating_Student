/** @vip/engine entry point (T-CM2 owns; other tasks add their export lines, docs/build/README.md §3). */
// Value re-exports only: a type-only `export { X }` crashes under tsx. Each owner edits only its own slot.

// ── T-CM2 (#1) ──
export { createEngineFactory } from "./engine/factory.js";
export { defaultDeps } from "./engine/deps.js";
export { TemplateSpeaker } from "./engine/stubs.js";
export { findRepoRoot, loadEngineConfig } from "./engine/config.js";
export { createLlmClient } from "./engine/llmClient.js";
export { FileCaseRepository } from "./cases/repository.js";
export { toCaseSummary } from "./cases/summary.js";
export { createTurnLogger } from "./log/turnLogger.js";

// ── T-CM6 (#5) ──
// T-CM6 S1.0: Encounter layer.
export { createEncounter, buildTurnLogLine } from "./encounter/index.js";

// ── T-CM3 (#2) ──
export { personaDeps } from "./persona/deps.js";
export { personaFactory } from "./persona/index.js";
export { createAffectModel, voiceStyler } from "./affect/index.js";
export { createMarkupParser } from "./speaker/markupParser.js";
export { createLlmSpeaker } from "./speaker/llmSpeaker.js";
export { renderSpeakerPrompt } from "./speaker/renderSpeakerPrompt.js";
export { createOpenAiLlmClient, FakeLlmClient, createReplayLlmClient, createLlmClientFor, modelParams } from "./llm/index.js";
// ── T-CM11 (#15): createBrain ──

// ── T-CM14 (#22): checklist debrief ──
export { deriveReferencePath, buildDebrief, renderDebriefMarkdown, CHECKLIST_KINDS } from "./debrief/index.js";
