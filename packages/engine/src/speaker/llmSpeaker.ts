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
 * The actor request for a context (without the abort signal).
 * @param ctx Speaker context.
 * @param config Engine config (`speakerModel`).
 * @returns The request.
 */
function actorRequest(ctx: SpeakerContext, config: EngineConfig): Omit<LlmRequest, "signal"> {
  const stages = stagesOf(ctx);
  return {
    model: config.speakerModel,
    messages: buildSpeakerMessages(ctx),
    maxTokens: TOKENS_PER_SENTENCE * effectiveMaxSentences(ctx) + TOKEN_HEADROOM,
    ...modelParams(config.speakerModel),
    ...(ctx.personaId ? { cacheKey: `vip:${ctx.personaId}:actor` } : {}), // #120 (no case id in the context)
    meta: {
      kind: "actor",
      ctx,
      ...(ctx.personaId ? { personaId: ctx.personaId } : {}),
      ...(stages ? { stages } : {}),
    },
  };
}

/**
 * Creates the LLM-backed Speaker. Raw markup deltas and the final usage item are passed through unchanged
 * (the engine runs the MarkupParser); aborting stops iteration and the underlying request.
 * @param llm LLM client.
 * @param config Engine config (`speakerModel`).
 * @returns A Speaker with `fingerprint` (#218: the rendered request, i.e. what the provider receives).
 */
export function createLlmSpeaker(llm: LlmClient, config: EngineConfig): Speaker {
  return {
    async *stream(ctx: SpeakerContext, signal: AbortSignal): AsyncIterable<LlmStreamItem> {
      const req: LlmRequest = { ...actorRequest(ctx, config), signal };
      if (signal.aborted) return;
      for await (const item of llm.stream(req)) {
        if (signal.aborted) return;
        yield item;
      }
    },
    fingerprint(ctx: SpeakerContext): string {
      // What the provider receives; `meta` (the context itself, for the replay bank and logs) is left out, so two
      // contexts that differ only in what the prompt does not render (e.g. affect numbers in the same band) match.
      const { meta: _meta, ...wire } = actorRequest(ctx, config);
      return JSON.stringify(wire);
    },
  };
}
