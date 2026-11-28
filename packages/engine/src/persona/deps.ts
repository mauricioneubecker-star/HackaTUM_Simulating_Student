/**
 * T-CM3's contribution to the engine's dependency bundle (S1.6): persona, affect, voice, markup and the LLM speaker.
 * `engine/deps.ts` spreads this into `defaultDeps()`; it replaces `stubPersonaDeps()` from `engine/stubs.ts`.
 */
import type { EngineDeps } from "@vip/shared";
import { createAffectModel, voiceStyler } from "../affect/index.js";
import type { stubPersonaDeps } from "../engine/stubs.js";
import { createLlmSpeaker } from "../speaker/llmSpeaker.js";
import { createMarkupParser } from "../speaker/markupParser.js";
import { renderSpeakerPrompt } from "../speaker/renderSpeakerPrompt.js";
import { personaFactory } from "./personaFactory.js";

/** Same shape as `stubPersonaDeps()` plus the optional external-speaker prompt renderer. */
export type PersonaDeps = ReturnType<typeof stubPersonaDeps> & Pick<EngineDeps, "renderSpeakerPrompt">;

/**
 * Build the persona-side parts of `EngineDeps`.
 * @returns personaFactory, affectModel, voiceStyler, markupParser, `speakers.llm` and renderSpeakerPrompt.
 */
export function personaDeps(): PersonaDeps {
  return {
    personaFactory,
    affectModel: createAffectModel,
    voiceStyler,
    markupParser: createMarkupParser,
    speakers: { llm: (llm, config) => createLlmSpeaker(llm, config) },
    renderSpeakerPrompt,
  };
}
