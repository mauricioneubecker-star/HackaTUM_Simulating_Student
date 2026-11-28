import type { EngineConfig, LlmClient, LlmRequest, LlmStreamItem, Speaker, SpeakerContext } from "@vip/shared";
import { buildSpeakerMessages } from "./prompt.js";

/** Rough token budget per sentence. */
const TOKENS_PER_SENTENCE = 60;

/**
 * Creates the LLM-backed Speaker. Raw markup deltas and the final usage item are passed through unchanged
 * (the engine runs the MarkupParser); aborting stops iteration and the underlying request.
 * @param llm LLM client.
 * @param config Engine config (`speakerModel`).
 * @returns A Speaker.
 */
export function createLlmSpeaker(llm: LlmClient, config: EngineConfig): Speaker {
  return {
    async *stream(ctx: SpeakerContext, signal: AbortSignal): AsyncIterable<LlmStreamItem> {
      const meta = { kind: "actor" as const, ctx };
      // TODO(merge): LlmRequest.meta from agent c
      const req = {
        model: config.speakerModel,
        messages: buildSpeakerMessages(ctx),
        maxTokens: TOKENS_PER_SENTENCE * ctx.maxSentences,
        temperature: 0.7,
        reasoning: "none",
        signal,
        meta,
      } as LlmRequest;
      if (signal.aborted) return;
      for await (const item of llm.stream(req)) {
        if (signal.aborted) return;
        yield item;
      }
    },
  };
}
