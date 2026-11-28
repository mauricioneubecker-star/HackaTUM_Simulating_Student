/**
 * OpenAI Chat Completions client behind the LlmClient seam (live mode). Streaming only.
 * The API key is never logged or put into error messages.
 */
import OpenAI from "openai";
import type { LlmClient, LlmRequest, LlmStreamItem } from "@vip/shared";
import { createKeepAliveDispatcher, sharedKeepAliveDispatcher, type KeepAliveDispatcher } from "./keepAlive.js";

/** Options of the OpenAI client. */
export interface OpenAiLlmOptions {
  /** API key; defaults to env `OPENAI_API_KEY`. Resolved lazily at the first request. */
  apiKey?: string;
  /** Fetch implementation injected into the SDK (tests use a mock; never a real key there). */
  fetch?: typeof fetch;
  /** Override of the API base URL. */
  baseURL?: string;
  /**
   * #83: idle keep-alive of the HTTP connection in ms (`0` = Node's default, 4 s). Default: env `LLM_KEEPALIVE_MS`
   * via the process-wide pool ({@link sharedKeepAliveDispatcher}). Ignored when `fetch` is injected.
   */
  keepAliveMs?: number;
}

/** Hard per-request timeout (ms), hot-path budget. */
const TIMEOUT_MS = 15000;

/**
 * Build the streaming Chat Completions body from an LlmRequest.
 * @param req Provider-neutral request.
 * @returns Request body for `chat.completions.create` with `stream: true`.
 */
export function buildOpenAiParams(req: LlmRequest): OpenAI.Chat.ChatCompletionCreateParamsStreaming {
  return {
    model: req.model,
    messages: req.messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(req.maxTokens !== undefined ? { max_completion_tokens: req.maxTokens } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.reasoning !== undefined ? { reasoning_effort: req.reasoning } : {}),
    // "fast" = OpenAI fast mode = service_tier "priority" (decision on issue #2, D-CM17).
    // #120: routes requests with the same prefix to the same cache shard (openai-node 6.49 `prompt_cache_key`).
    ...(req.cacheKey ? { prompt_cache_key: req.cacheKey } : {}),
    ...(req.serviceTier === "fast" ? { service_tier: "priority" as const } : {}),
  };
}

/**
 * The keep-alive dispatcher for a client (#83 lever 1). None with an injected fetch: the SDK warns that a dispatcher
 * must come from the same undici as the fetch, and a test fetch does not use one.
 * @param opts Client options.
 * @returns The dispatcher (shared pool for the env default, an own one for an explicit `keepAliveMs`), or undefined.
 */
export function keepAliveDispatcherFor(opts: OpenAiLlmOptions): KeepAliveDispatcher | undefined {
  if (opts.fetch) return undefined;
  return opts.keepAliveMs !== undefined ? createKeepAliveDispatcher(opts.keepAliveMs) : sharedKeepAliveDispatcher();
}

/**
 * Create the live client.
 * @param opts Optional key, injected fetch, base URL.
 * @returns LlmClient; `stream` ends silently (no usage item) when `req.signal` aborts, throws on API errors.
 */
export function createOpenAiLlmClient(opts: OpenAiLlmOptions = {}): LlmClient {
  let sdk: OpenAI | undefined;
  /**
   * Lazily construct the SDK so the engine can be wired without a key in replay mode.
   * @returns The SDK instance.
   */
  const getSdk = (): OpenAI => {
    if (sdk) return sdk;
    const apiKey = opts.apiKey ?? process.env["OPENAI_API_KEY"];
    if (!apiKey) throw new Error("OpenAI client: no API key (set OPENAI_API_KEY or pass apiKey)");
    const dispatcher = keepAliveDispatcherFor(opts);
    sdk = new OpenAI({
      apiKey,
      maxRetries: 1,
      timeout: TIMEOUT_MS,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
      ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
      ...(dispatcher ? { fetchOptions: { dispatcher } } : {}),
    });
    return sdk;
  };

  return {
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      if (req.signal?.aborted) return;
      try {
        const stream = await getSdk().chat.completions.create(
          buildOpenAiParams(req),
          req.signal ? { signal: req.signal } : {},
        );
        let sawUsage = false;
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content;
          if (text) yield { type: "delta", text };
          if (chunk.usage) {
            sawUsage = true;
            const cached = chunk.usage.prompt_tokens_details?.cached_tokens;
            yield {
              type: "usage",
              inputTokens: chunk.usage.prompt_tokens,
              outputTokens: chunk.usage.completion_tokens,
              ...(cached !== undefined ? { cachedTokens: cached } : {}),
            };
          }
        }
        // The contract ends every stream with a usage item; some providers/proxies omit it (review #2 nit).
        if (!sawUsage && !req.signal?.aborted) yield { type: "usage", inputTokens: 0, outputTokens: 0 };
      } catch (err) {
        if (req.signal?.aborted) return;
        throw err;
      }
    },
  };
}
