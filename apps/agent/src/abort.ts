/**
 * Abort detection shared by providers and pipelines (#3): cancelling a reply's TTS / engine request on barge-in,
 * preemptive generation or interruption is normal and must never be reported as a session error.
 */

/** How deep {@link isAbortError} follows wrapped errors (`TTSError.error`, `ErrorEvent.error.error`, `cause`). */
const MAX_DEPTH = 4;

/**
 * True for an error caused by an abort / cancellation:
 *   - a DOM / Node `AbortError` (`AbortSignal.abort()` reason, `fetch` abort, our own engine-call signal);
 *   - the OpenAI SDK's `APIUserAbortError` ("Request was aborted."). In openai 6.x its `name` stays "Error", so the
 *     LiveKit OpenAI plugin 1.11.0 (which only checks `name === "AbortError"`) does not recognise it; matched here by
 *     class name (`openai` is not a direct dependency of @vip/agent, so no `instanceof`);
 *   - any of the above wrapped by LiveKit (`TTSError` / `STTError` / `LLMError` keep it in `.error`, the session's
 *     `ErrorEvent` wraps those once more) or carried as `.cause`.
 * @param err Anything thrown or emitted.
 * @param depth Current unwrap depth (internal; callers omit it).
 * @returns Whether the error is an abort.
 */
export function isAbortError(err: unknown, depth = 0): boolean {
  if (typeof err !== "object" || err === null || depth > MAX_DEPTH) return false;
  const e = err as { name?: unknown; constructor?: { name?: unknown }; error?: unknown; cause?: unknown };
  if (e.name === "AbortError" || e.name === "APIUserAbortError") return true;
  if (e.constructor?.name === "APIUserAbortError") return true;
  return isAbortError(e.error, depth + 1) || isAbortError(e.cause, depth + 1);
}
