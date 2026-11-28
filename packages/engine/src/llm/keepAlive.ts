/**
 * #83 lever 1 (research 15 T10 / L3): a keep-alive HTTP dispatcher for the OpenAI client.
 *
 * Why: `openai` 6.49.0 calls the global `fetch` (`internal/shims.js` `getDefaultFetch`), i.e. Node's bundled undici
 * (7.16.0 on Node 24.9). Its Agent closes an idle socket after `keepAliveTimeout` = 4 s unless the server sends a
 * `Keep-Alive: timeout=` hint; api.openai.com (Cloudflare) sends only `Connection: keep-alive`. A student turn is
 * usually more than 4 s after the previous LLM call, so every turn's first call paid a new TCP + TLS handshake
 * (~45-80 ms measured from a good network, 100-250 ms estimated on venue Wi-Fi).
 *
 * How: a second Agent of the same bundled undici (its class is read from the global dispatcher that undici installs
 * under `Symbol.for("undici.globalDispatcher.1")`, `lib/global.js`), passed only to our SDK instances via
 * `fetchOptions.dispatcher`. The process-wide global dispatcher is not changed. If the class cannot be found (other
 * runtime, a proxy dispatcher installed globally), the client keeps Node's default and nothing breaks.
 *
 * Switch: env `LLM_KEEPALIVE_MS` (idle keep-alive in ms; default {@link DEFAULT_KEEPALIVE_MS}; `0` = off, Node default).
 */

/** Default idle keep-alive (ms): longer than a typical gap between two student turns. */
export const DEFAULT_KEEPALIVE_MS = 60_000;
/** Upper bound for `LLM_KEEPALIVE_MS` (undici's own `keepAliveMaxTimeout` default is 10 min). */
export const MAX_KEEPALIVE_MS = 600_000;

/** Symbol under which undici (npm and Node's bundled copy) stores the global dispatcher (undici `lib/global.js`). */
const GLOBAL_DISPATCHER = Symbol.for("undici.globalDispatcher.1");

/** Minimal shape of an undici Dispatcher (what fetch's `dispatcher` option needs, plus close). */
export interface KeepAliveDispatcher {
  dispatch: (...args: never[]) => unknown;
  close: () => Promise<void>;
}

/**
 * Reads `LLM_KEEPALIVE_MS`.
 * @param env Environment (usually process.env).
 * @returns Keep-alive in ms (0 = off); invalid values give the default; capped at MAX_KEEPALIVE_MS.
 */
export function keepAliveMsFromEnv(env: Record<string, string | undefined>): number {
  const raw = env["LLM_KEEPALIVE_MS"]?.trim();
  if (!raw) return DEFAULT_KEEPALIVE_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_KEEPALIVE_MS;
  return Math.min(Math.round(n), MAX_KEEPALIVE_MS);
}

/**
 * Creates a keep-alive Agent of the undici that backs the global `fetch`.
 * @param keepAliveMs Idle keep-alive in ms; `<= 0` returns undefined (Node default).
 * @returns The dispatcher, or undefined when off or when no compatible Agent class is found.
 */
export function createKeepAliveDispatcher(keepAliveMs: number): KeepAliveDispatcher | undefined {
  if (!(keepAliveMs > 0)) return undefined;
  try {
    // Node loads its bundled undici lazily; constructing Headers loads it, and undici then installs its global Agent.
    void new Headers();
    const global = (globalThis as Record<symbol, unknown>)[GLOBAL_DISPATCHER] as
      | { constructor?: unknown; dispatch?: unknown }
      | undefined;
    const Ctor = global?.constructor as (new (opts: object) => KeepAliveDispatcher) | undefined;
    // Only a plain Agent: a ProxyAgent or a custom global dispatcher takes other options.
    if (typeof global?.dispatch !== "function" || typeof Ctor !== "function" || Ctor.name !== "Agent") return undefined;
    return new Ctor({ keepAliveTimeout: keepAliveMs, keepAliveMaxTimeout: Math.max(keepAliveMs, MAX_KEEPALIVE_MS) });
  } catch {
    return undefined;
  }
}

let shared: { ms: number; dispatcher: KeepAliveDispatcher | undefined } | undefined;

/**
 * The process-wide keep-alive dispatcher for `LLM_KEEPALIVE_MS` (one connection pool per process, shared by the LLM
 * client and the warm-up, so a warm-up warms the pool the next real call uses).
 * @param env Environment (default process.env).
 * @returns The shared dispatcher, or undefined when off / unavailable.
 */
export function sharedKeepAliveDispatcher(
  env: Record<string, string | undefined> = process.env,
): KeepAliveDispatcher | undefined {
  const ms = keepAliveMsFromEnv(env);
  if (shared?.ms !== ms) shared = { ms, dispatcher: createKeepAliveDispatcher(ms) };
  return shared.dispatcher;
}
