/**
 * Small helpers shared by the LLM clients: abortable sleep, word chunking, token estimate (fake, replay) and
 * model-dependent request params (LlmSpeaker).
 */
import type { LlmRequest } from "@vip/shared";

/**
 * Sleep that wakes early when the signal aborts.
 * @param ms Delay in milliseconds (<= 0 resolves immediately).
 * @param signal Optional abort signal.
 * @returns Promise resolving `true` if the full delay elapsed, `false` if aborted first.
 */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Split text into word-sized chunks that concatenate back to the exact input (whitespace stays attached
 * to the following word), so markup such as `{F-pain}` arrives as its own small delta like real streaming.
 * @param text Text to split.
 * @returns Chunks; `chunks.join("") === text`.
 */
export function chunkWords(text: string): string[] {
  return text.match(/\s*\S+|\s+$/g) ?? [];
}

/**
 * Rough token estimate (4 characters per token) for fake usage items.
 * @param text Any text.
 * @returns Estimated token count (>= 0).
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Request params that depend on the model family (review #2, finding 8). Reasoning models reject `temperature`;
 * gpt-6 / o-series and gpt-5.x (`gpt-5.4-mini`) accept `reasoning: "none"`, plain gpt-5 only goes down to
 * `"minimal"`; gpt-4.1 / gpt-4o have no
 * reasoning effort but take a temperature.
 * @param model Model id, e.g. `gpt-6-luna`, `gpt-5-mini`, `o4-mini`, `gpt-4.1-mini`.
 * @param reasoning Optional effort override (#105: env `BRAIN_REASONING` / `SLOW_BRAIN_REASONING`); only applied to
 *   models that take a `reasoning` param (gpt-6, o-series, gpt-5.x); others ignore it. `minimal` is rejected by
 *   gpt-5.x point releases (400), pick `none` or `low` there.
 * @returns `reasoning` and/or `temperature` to spread into an `LlmRequest`.
 */
export function modelParams(model: string, reasoning?: LlmRequest["reasoning"]): Pick<LlmRequest, "reasoning" | "temperature"> {
  const m = model.toLowerCase();
  if (m.startsWith("gpt-6") || /^o\d/.test(m)) return { reasoning: reasoning ?? "none" };
  // gpt-5.x point releases (gpt-5.4-mini) reject "minimal" with a 400 and accept "none" (#59, live 2026-11-28).
  if (/^gpt-5\.\d/.test(m)) return { reasoning: reasoning ?? "none" };
  if (m.startsWith("gpt-5")) return { reasoning: reasoning ?? "minimal" };
  if (m.startsWith("gpt-4.1") || m.startsWith("gpt-4o")) return { temperature: 0.7 };
  // Unknown model (fake, replay, other providers): assume a non-reasoning chat model; no reasoning param, temperature 0.7.
  return { temperature: 0.7 };
}
