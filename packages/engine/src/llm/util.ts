/**
 * Small helpers shared by the scripted LLM clients (fake, replay): abortable sleep, word chunking, token estimate.
 */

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
