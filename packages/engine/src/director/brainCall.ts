/**
 * Brain call with the engine-owned timeout and fallback events (T-CM2 S1.2c; D-CM16, LM's guard boundary on #1):
 * runs `LlmDirector.decide` against one AbortSignal (timeout, caller abort), never waits beyond the timeout even if
 * the brain ignores the signal, and reports why the turn must fall back to the rule Director. Never rejects.
 */
import type { BrainDecision, BrainInput, LlmDirector } from "@vip/shared";
import { isBrainDecisionShape } from "./brainGuard.js";

/** Event when a turn falls back to the rule Director (CONTRACTS §3 0.2.4). */
export const BRAIN_FALLBACK_EVENT = "brain_fallback";
/** Prefix of the error-code event (`brain_error:<code>`, LM's request on #1). */
export const BRAIN_ERROR_EVENT = "brain_error:";

/** Result of {@link decideWithTimeout}. */
export type BrainCallOutcome =
  | { ok: true; decision: BrainDecision; ms: number }
  | { ok: false; code: string; events: string[]; ms: number };

/** Options of {@link decideWithTimeout}. */
export interface BrainCallOptions {
  /** Budget in ms (EngineConfig.brainTimeoutMs ?? DEFAULT_BRAIN_TIMEOUT_MS). */
  timeoutMs: number;
  /** Caller abort (new turn, session end). */
  signal?: AbortSignal;
  /** Monotonic clock in ms (default `performance.now`). */
  now?: () => number;
}

/**
 * Error code of a rejected brain call: `err.code` when it is a short snake_case string (T-CM11's `BrainError`),
 * else `llm_error`; a `schema` error with a sanitised `path` gives `schema:<path>` (#80).
 * @param err Rejection value.
 * @returns Code.
 */
export function brainErrorCode(err: unknown): string {
  const { code, path } = (err ?? {}) as { code?: unknown; path?: unknown };
  if (typeof code !== "string" || !/^[a-z][a-z_]{0,31}$/.test(code)) return "llm_error";
  return code === "schema" && typeof path === "string" && /^[A-Za-z0-9_.?]{1,80}$/u.test(path) ? `schema:${path}` : code;
}

/**
 * Call the brain within the budget.
 * @param brain The LlmDirector (T-CM11 `createBrain`).
 * @param input BrainInput for this turn.
 * @param opts Timeout, caller signal, clock.
 * @returns `{ok: true, decision}` for a structurally usable decision (then run the guard), else `{ok: false, code,
 *   events: ["brain_fallback", "brain_error:<code>"]}` with code `timeout` (own timer), `aborted` (caller), `schema`
 *   (resolved with a non-decision) or the brain's own code; `ms` = wall time until the outcome.
 */
export async function decideWithTimeout(brain: LlmDirector, input: BrainInput, opts: BrainCallOptions): Promise<BrainCallOutcome> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const ctrl = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const fail = (code: string): BrainCallOutcome => ({
    ok: false,
    code,
    events: [BRAIN_FALLBACK_EVENT, `${BRAIN_ERROR_EVENT}${code}`],
    ms: now() - t0,
  });
  if (opts.signal?.aborted) return fail("aborted");
  const stop = new Promise<"timeout" | "aborted">((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
      resolve("timeout");
    }, Math.max(0, opts.timeoutMs));
    onAbort = () => {
      ctrl.abort();
      resolve("aborted");
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const call = Promise.resolve()
      .then(() => brain.decide(input, ctrl.signal))
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    const first = await Promise.race([call, stop]);
    if (first === "timeout" || first === "aborted") return fail(first);
    if ("error" in first) return fail(timedOut ? "timeout" : opts.signal?.aborted ? "aborted" : brainErrorCode(first.error));
    if (!isBrainDecisionShape(first.value)) return fail("schema");
    return { ok: true, decision: first.value, ms: now() - t0 };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort) opts.signal?.removeEventListener("abort", onAbort);
    ctrl.abort();
  }
}
