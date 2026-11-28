/**
 * `LlmClient` wrapper that reports every call's `usage` stream item to a `UsageRecorder` (T-CM41, #72).
 * Applied by `createLlmClient` in `live` mode, so speaker, brain and analyzer calls of every path are recorded.
 */
import type { LlmClient, LlmRequest, LlmStreamItem, UsageKind, UsageRecorder } from "@vip/shared";

/**
 * Map the request's `meta.kind` to a usage kind.
 * @param req Request.
 * @returns "brain" / "analyzer" / "slow_brain" (#105); everything else (the actor, or no meta) is "speaker".
 */
export function usageKindOf(req: LlmRequest): UsageKind {
  const k = req.meta?.kind;
  return k === "brain" || k === "analyzer" ? k : k === "slow_brain" ? "slow_brain" : "speaker";
}

/**
 * Wrap a client so each call's usage is recorded.
 * @param inner Client to wrap.
 * @param recorder Where usage goes.
 * @returns A client that yields the inner stream unchanged and records its `usage` item(s).
 */
export function withUsageRecording(inner: LlmClient, recorder: UsageRecorder): LlmClient {
  return {
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      for await (const item of inner.stream(req)) {
        if (item.type === "usage") {
          recorder.record({
            kind: usageKindOf(req),
            model: req.model,
            inputTokens: item.inputTokens,
            ...(item.cachedTokens !== undefined ? { cachedTokens: item.cachedTokens } : {}),
            outputTokens: item.outputTokens,
          });
        }
        yield item;
      }
    },
  };
}
