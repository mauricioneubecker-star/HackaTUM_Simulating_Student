/**
 * FakeLlmClient: scripted chunks for unit tests. No network, honours abort.
 */
import type { LlmClient, LlmRequest, LlmStreamItem } from "@vip/shared";
import { abortableSleep, chunkWords, estimateTokens } from "./util.js";

/** Timing options of the scripted clients (milliseconds, default 0). */
export interface FakeLlmOptions {
  /** Delay before the first delta. */
  firstTokenMs?: number;
  /** Delay between deltas. */
  deltaMs?: number;
}

/** Scripted client: emits the given chunks (or a function of the request) as deltas, then one usage item. */
export class FakeLlmClient implements LlmClient {
  /** Requests received so far (for assertions). */
  readonly requests: LlmRequest[] = [];

  /**
   * @param script Chunks to emit, or a function returning the full reply text (emitted as one delta per word).
   * @param opts First-token and per-delta delays.
   */
  constructor(
    private readonly script: string[] | ((req: LlmRequest) => string),
    private readonly opts: FakeLlmOptions = {},
  ) {}

  /**
   * Stream the scripted reply; stops silently (no usage item) when `req.signal` aborts.
   * @param req Request (recorded in `requests`).
   * @returns Async iterable of deltas, then usage.
   */
  async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
    this.requests.push(req);
    const chunks = Array.isArray(this.script) ? this.script : chunkWords(this.script(req));
    let out = 0;
    for (let i = 0; i < chunks.length; i++) {
      const ok = await abortableSleep(i === 0 ? (this.opts.firstTokenMs ?? 0) : (this.opts.deltaMs ?? 0), req.signal);
      if (!ok || req.signal?.aborted) return;
      const text = chunks[i]!;
      out += estimateTokens(text);
      yield { type: "delta", text };
    }
    const input = req.messages.reduce((n, m) => n + estimateTokens(m.content), 0);
    yield { type: "usage", inputTokens: input, outputTokens: out };
  }
}
