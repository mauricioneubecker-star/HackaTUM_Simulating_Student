/**
 * Slow brain runner (#105): one asynchronous LLM call at a time, off the critical path. `start()` returns at once; the
 * call settles into a result (plan or error, never a rejection) that the engine takes with `take()`. Latency is
 * measured here and reported on the result, so it is never part of the fast brain's timings. The runner writes nothing
 * into session state: the engine decides what a plan may change (mood target, note, improvised details, avoid list).
 */
import type { LlmClient, LlmRequest } from "@vip/shared";
import { modelParams } from "../llm/util.js";
import { buildSlowMessages, type SlowBrainInput } from "./prompt.js";
import { parseSlowPlan, SlowBrainError, type SlowBrainErrorCode, type SlowPlan } from "./schema.js";

/** Output token cap of one call (reasoning tokens count against it on reasoning models). */
export const SLOW_MAX_TOKENS = 4000;

/** Token usage of one call. */
export interface SlowUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
}

/** Outcome of one finished call. */
export type SlowResult = {
  /** Turn after which the call started. */
  fromTurn: number;
  model: string;
  /** Wall time of the call, ms. */
  latencyMs: number;
  usage?: SlowUsage;
} & ({ ok: true; plan: SlowPlan } | { ok: false; error: SlowBrainErrorCode });

/** Options of {@link SlowBrain}. */
export interface SlowBrainOptions {
  llm: LlmClient;
  model: string;
  reasoning: NonNullable<LlmRequest["reasoning"]>;
  /** Hard budget of one call, ms. */
  timeoutMs: number;
  /** Clock, ms (engine clock; tests). */
  now: () => number;
  /** Prompt-cache routing key. */
  cacheKey?: string;
}

/** An in-flight or finished-but-untaken call. */
interface Call {
  fromTurn: number;
  done: Promise<void>;
  result?: SlowResult;
  abort: AbortController;
}

/** At most one call at a time; results wait until taken. */
export class SlowBrain {
  private call: Call | undefined;

  /** @param opts LLM client, model, reasoning, budget, clock. */
  constructor(private readonly opts: SlowBrainOptions) {}

  /** @returns Turn after which the current (in-flight or untaken) call started, if any. */
  get pendingFromTurn(): number | undefined {
    return this.call?.fromTurn;
  }

  /**
   * Start a call unless one is pending.
   * @param input What the slow brain may see; `input.turn` is the call's `fromTurn`.
   * @returns True if started, false if a call is still pending (in flight, or finished but not yet taken).
   */
  start(input: SlowBrainInput): boolean {
    if (this.call) return false;
    const abort = new AbortController();
    const call: Call = { fromTurn: input.turn, abort, done: Promise.resolve() };
    call.done = this.run(input, abort).then((r) => {
      call.result = r;
    });
    this.call = call;
    return true;
  }

  /**
   * Wait for the pending call if it started at or before `maxFromTurn` (text runner: the 1-turn lag).
   * @param maxFromTurn Latest start turn that is awaited.
   * @returns Resolves when that call has settled (never rejects); at once if there is none.
   */
  async settle(maxFromTurn: number): Promise<void> {
    const c = this.call;
    if (c && c.fromTurn <= maxFromTurn) await c.done;
  }

  /**
   * Take the finished result (the pending slot is freed).
   * @param maxFromTurn Only a call that started at or before this turn qualifies (default: any).
   * @returns The result, or undefined while still in flight / none / too recent.
   */
  take(maxFromTurn = Infinity): SlowResult | undefined {
    const c = this.call;
    if (!c?.result || c.fromTurn > maxFromTurn) return undefined;
    this.call = undefined;
    return c.result;
  }

  /** Abort a pending call and drop its result (session end). */
  dispose(): void {
    this.call?.abort.abort();
    this.call = undefined;
  }

  /**
   * Run one call to a result.
   * @param input Slow-brain input.
   * @param abort Controller aborted by timeout or `dispose()`.
   * @returns The result (never rejects).
   */
  private async run(input: SlowBrainInput, abort: AbortController): Promise<SlowResult> {
    const { llm, model, reasoning, timeoutMs, now } = this.opts;
    const t0 = now();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, timeoutMs);
    const base = { fromTurn: input.turn, model };
    let usage: SlowUsage | undefined;
    const fail = (error: SlowBrainErrorCode): SlowResult => ({ ...base, latencyMs: now() - t0, ...(usage ? { usage } : {}), ok: false, error });
    try {
      const req: LlmRequest = {
        model,
        messages: buildSlowMessages(input),
        maxTokens: SLOW_MAX_TOKENS,
        ...modelParams(model, reasoning),
        ...(this.opts.cacheKey ? { cacheKey: this.opts.cacheKey } : {}),
        signal: abort.signal,
        meta: { kind: "slow_brain" },
      };
      let text = "";
      for await (const item of llm.stream(req)) {
        if (item.type === "delta") text += item.text;
        else usage = { inputTokens: item.inputTokens, outputTokens: item.outputTokens, ...(item.cachedTokens !== undefined ? { cachedTokens: item.cachedTokens } : {}) };
      }
      if (abort.signal.aborted) return fail(timedOut ? "timeout" : "aborted");
      const plan = parseSlowPlan(text);
      return { ...base, latencyMs: now() - t0, ...(usage ? { usage } : {}), ok: true, plan };
    } catch (err) {
      if (abort.signal.aborted) return fail(timedOut ? "timeout" : "aborted");
      return fail(err instanceof SlowBrainError ? err.code : "llm_error");
    } finally {
      clearTimeout(timer);
    }
  }
}
