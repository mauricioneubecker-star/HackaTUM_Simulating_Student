import type {
  EngineConfig, FactId, FactStage, LlmClient, LlmRequest, LlmStreamItem, Speaker, SpeakerContext,
} from "@vip/shared";
import { modelParams } from "../llm/util.js";
import { buildSpeakerMessages, effectiveMaxSentences } from "./prompt.js";

/** Token budget per sentence (review #2: at least 40). */
const TOKENS_PER_SENTENCE = 60;
/** Fixed headroom on top of the per-sentence budget (markup ids, a tag). */
const TOKEN_HEADROOM = 20;

/**
 * Collects the stages the engine put on `ctx.factsNow` (review #2, finding 1), for `LlmRequest.meta.stages`.
 * @param ctx Speaker context.
 * @returns Stage per fact id, or undefined when no fact carries one.
 */
function stagesOf(ctx: SpeakerContext): Record<FactId, FactStage> | undefined {
  const out: Record<FactId, FactStage> = {};
  let any = false;
  for (const f of ctx.factsNow) {
    if (f.stage) {
      out[f.id] = f.stage;
      any = true;
    }
  }
  return any ? out : undefined;
}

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
      const stages = stagesOf(ctx);
      const req: LlmRequest = {
        model: config.speakerModel,
        messages: buildSpeakerMessages(ctx),
        maxTokens: TOKENS_PER_SENTENCE * effectiveMaxSentences(ctx) + TOKEN_HEADROOM,
        ...modelParams(config.speakerModel),
        ...(ctx.personaId ? { cacheKey: `vip:${ctx.personaId}:actor` } : {}), // #120 (no case id in the context)
        signal,
        meta: {
          kind: "actor",
          ctx,
          ...(ctx.personaId ? { personaId: ctx.personaId } : {}),
          ...(stages ? { stages } : {}),
        },
      };
      if (signal.aborted) return;
      for await (const item of llm.stream(req)) {
        if (signal.aborted) return;
        yield item;
      }
    },
  };
}
