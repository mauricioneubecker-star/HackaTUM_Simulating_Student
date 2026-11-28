/**
 * #83 lever 2 (research 15 T10 / L3): a zero-token warm-up request that opens the TLS connection to the LLM API
 * before the turn's first real call needs it. Fired at session start and when the student starts speaking.
 *
 * The request is `GET /v1/models/{model}` (`openai` 6.49.0 `models.retrieve`, `resources/models.js`): no tokens, no
 * cost, so it is on by default (env `LLM_WARMUP`, `0` / `false` / `off` turns it off). It goes through the same
 * keep-alive pool as the LLM client ({@link sharedKeepAliveDispatcher}, lever 1), so the next brain / actor call
 * reuses the warm socket. It does not warm the prompt cache (that needs a paid call with the real prefix, and the
 * prefixes are below the 1024-token cache minimum, #83 lever 4). Never blocks a turn: fire-and-forget, at most one in
 * flight and one per `minIntervalMs`, failures are swallowed and reported as an event.
 */
import OpenAI from "openai";
import { sharedKeepAliveDispatcher } from "./keepAlive.js";

/** Minimum gap between two warm-ups (ms); the keep-alive pool (60 s default) bridges the time between them. */
export const WARMUP_MIN_INTERVAL_MS = 15_000;
/** Timeout of one warm-up request (ms); it never delays a turn, the bound only frees the slot. */
export const WARMUP_TIMEOUT_MS = 5_000;
/** Event prefix for a failed warm-up (`llm_warmup_failed:<error name>`). */
export const WARMUP_FAILED_EVENT = "llm_warmup_failed:";

/** Options of {@link createLlmWarmup}. */
export interface LlmWarmupOptions {
  /** Model id used in the warm-up path (any valid id; the call only reads its metadata). */
  model: string;
  /** API key; defaults to env `OPENAI_API_KEY`; without one the warm-up does nothing. */
  apiKey?: string;
  /** Override of the API base URL. */
  baseURL?: string;
  /** Minimum gap between warm-ups (default WARMUP_MIN_INTERVAL_MS). */
  minIntervalMs?: number;
  /** Monotonic clock in ms (default `performance.now`). */
  now?: () => number;
  /** Test seam: the request to make (default: `models.retrieve(model)` over the shared keep-alive pool). */
  request?: (model: string) => Promise<unknown>;
  /** Receives `llm_warmup_failed:<name>` on a failure (default: console.warn). */
  onEvent?: (event: string) => void;
}

/** A rate-limited, fire-and-forget connection warmer. */
export interface LlmWarmup {
  /**
   * Starts a warm-up unless one is in flight or the last one started less than `minIntervalMs` ago.
   * @param reason Why (`session_start`, `user_speaking`); only for debugging.
   * @returns True when a request was started.
   */
  warm(reason: string): boolean;
}

/**
 * Reads `LLM_WARMUP`.
 * @param env Environment (usually process.env).
 * @returns False for `0`, `false`, `off`, `no` (any case); true otherwise (default on: the call is free).
 */
export function warmupEnabledFromEnv(env: Record<string, string | undefined>): boolean {
  const raw = env["LLM_WARMUP"]?.trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
}

/**
 * Builds the default warm-up request: a lazily created SDK instance (no retries, short timeout) on the shared
 * keep-alive pool.
 * @param apiKey API key.
 * @param baseURL Optional base URL.
 * @returns The request function.
 */
function defaultRequest(apiKey: string, baseURL: string | undefined): (model: string) => Promise<unknown> {
  let sdk: OpenAI | undefined;
  return (model) => {
    if (!sdk) {
      const dispatcher = sharedKeepAliveDispatcher();
      sdk = new OpenAI({
        apiKey,
        maxRetries: 0,
        timeout: WARMUP_TIMEOUT_MS,
        ...(baseURL ? { baseURL } : {}),
        ...(dispatcher ? { fetchOptions: { dispatcher } } : {}),
      });
    }
    return sdk.models.retrieve(model);
  };
}

/**
 * Creates the warmer.
 * @param opts Model, key, interval, clock, request seam, event sink.
 * @returns The warmer; `warm()` never throws.
 */
export function createLlmWarmup(opts: LlmWarmupOptions): LlmWarmup {
  const now = opts.now ?? (() => performance.now());
  const minInterval = opts.minIntervalMs ?? WARMUP_MIN_INTERVAL_MS;
  const onEvent = opts.onEvent ?? ((e: string) => console.warn(`[vip] ${e}`));
  let request = opts.request;
  let inFlight = false;
  let lastStart = -Infinity;
  return {
    warm(reason: string): boolean {
      void reason;
      if (inFlight || now() - lastStart < minInterval) return false;
      if (!request) {
        const apiKey = opts.apiKey ?? process.env["OPENAI_API_KEY"];
        if (!apiKey) return false;
        request = defaultRequest(apiKey, opts.baseURL);
      }
      inFlight = true;
      lastStart = now();
      let pending: Promise<unknown>;
      try {
        pending = Promise.resolve(request(opts.model));
      } catch (err) {
        pending = Promise.reject(err);
      }
      pending
        .catch((err: unknown) => {
          // The error name only: provider messages can quote a masked key.
          const name = (err as { name?: unknown })?.name;
          try {
            onEvent(`${WARMUP_FAILED_EVENT}${typeof name === "string" && /^\w{1,40}$/.test(name) ? name : "error"}`);
          } catch {
            // a broken sink must not surface as an unhandled rejection
          }
        })
        .finally(() => {
          inFlight = false;
        });
      return true;
    },
  };
}
