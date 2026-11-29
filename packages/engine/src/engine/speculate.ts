/**
 * Speculative speaker (#218, T-CM114, D-CM113): start the Speaker on the rule Director's plan while the brain is still
 * deciding, hold its output inside the engine, and keep it only when the final request is the same.
 *
 * Disclosure guarantee: a `SpeculativeSpeech` never hands out text before the verdict. `adopt()` is the only way to
 * read its items, and the engine calls it only when `Speaker.fingerprint` of the speculated context equals the one of
 * the final (guarded) context, both after `normaliseForSpec`. Equal fingerprints mean the provider got the same request
 * the final plan would send, so the kept text is a reply to the final plan; any difference nobody thought of is a
 * miss (the speculation is dropped and the Speaker is called normally), never a leak. `normaliseForSpec` may only
 * remove acting advice (a `neutral` stage direction), never add anything, so the speculated request never holds more
 * than the final one.
 *
 * A dropped speculation keeps running to its end (drained, not aborted; #218 open question, recommended) unless the
 * turn is aborted, so its usage item arrives and the live usage recorder (`withUsageRecording`) meters the wasted call
 * exactly; the turn log's `speculation.wasted` holds it when the call had ended by the time the reply did (the reply
 * never waits for it). `SpecBreaker` turns speculation off for the rest of a session when it rarely hits.
 */
import { DEFAULT_SPEC_STRICTNESS, type LlmStreamItem, type SpecStrictness, type SpeculationLog, type Speaker, type SpeakerContext } from "@vip/shared";
import { turnLines } from "../speaker/prompt.js";

/** Predicate strictness (CONTRACTS §5 `SpecStrictness`; #218 open question, `neutral-direction-ignored` recommended). */
export type { SpecStrictness };
export { DEFAULT_SPEC_STRICTNESS };

/** Breaker window: the last N speculated turns (kept or mismatch) are looked at. */
export const SPEC_BREAKER_WINDOW = 8;
/** Breaker: fewer hits than this in a full window turns speculation off for the session. */
export const SPEC_BREAKER_MIN_HITS = 3;

/** Speculation outcome of a turn (`SpeculationLog.outcome`). */
export type SpecOutcome = SpeculationLog["outcome"];


/** Token usage of one Speaker call. */
export interface SpecUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
}

/**
 * The context as the speculation compares it (#218). With `neutral-direction-ignored`, a `neutral` stage direction is
 * removed; nothing else changes. Never adds anything.
 * @param ctx Speaker context.
 * @param strictness Predicate strictness.
 * @returns The same object when nothing is removed, else a copy without `direction`.
 */
export function normaliseForSpec(ctx: SpeakerContext, strictness: SpecStrictness): SpeakerContext {
  if (strictness === "strict" || ctx.direction?.intent !== "neutral") return ctx;
  const { direction: _direction, ...rest } = ctx;
  return rest;
}

/** Context keys reported under another name in `SpeculationLog.diff` (the plan's field names). */
const DIFF_NAME: Readonly<Partial<Record<keyof SpeakerContext, string>>> = {
  factsNow: "releases",
  iceNow: "ice",
  deflections: "deflections",
  end: "end",
  orders: "orders",
  direction: "direction",
};
/** Keys compared through the rendered affect lines instead of their values. */
const AFFECT_KEYS = new Set<string>(["affect", "rapport", "baselineAffect"]);

/**
 * The affect lines as the actor prompt renders them (mood word and band, rapport band, pause line, feeling line).
 * @param ctx Context.
 * @returns The lines joined.
 */
function affectLinesOf(ctx: SpeakerContext): string {
  try {
    return turnLines(ctx, true)
      .slice(0, 3)
      .filter((s) => /^You feel|^Pauses|^Feeling/.test(s))
      .join("|");
  } catch {
    return JSON.stringify([ctx.affect, ctx.rapport]);
  }
}

/**
 * Which parts of two contexts differ, by name only (never a value: the names go into the turn log). Fact, ICE and
 * order lists are named as the plan's fields (`releases`, `ice`, `orders`); affect counts as `affect` only when the
 * rendered affect lines differ. Diagnostic: the verdict itself is the fingerprint comparison.
 * @param a Speculated context (normalised).
 * @param b Final context (normalised).
 * @returns Sorted field names; `other` when only something the names do not cover differs.
 */
export function specDiff(a: SpeakerContext, b: SpeakerContext): string[] {
  const out = new Set<string>();
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof SpeakerContext>;
  for (const k of keys) {
    if (AFFECT_KEYS.has(k)) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.add(DIFF_NAME[k] ?? k);
  }
  if (affectLinesOf(a) !== affectLinesOf(b)) out.add("affect");
  return out.size ? [...out].sort() : ["other"];
}

/** Marks of the speculative call, ms since `t0` (CONTRACTS §2 `specRequest`, `specFirstToken`, `specFirstSentence`). */
export interface SpecMarks {
  specRequest: number;
  specFirstToken?: number;
  specFirstSentence?: number;
}

/**
 * Sentence end in raw markup: terminal punctuation, optionally a closing quote / bracket, then any fact / ICE markers
 * (`{F-x}`) or emotion tags (`[sigh]`) the actor writes right after it, then whitespace (`"Ten a day.{F-x} Since…"`).
 */
const SENTENCE_END = /[.!?…]["')\]]?(?:\{[^{}\s]*\}|\[[^[\]\s]*\])*\s/;

/**
 * A Speaker call started on a speculated context. Its items stay inside until `adopt()`.
 */
export class SpeculativeSpeech {
  /** `Speaker.fingerprint` of the speculated (normalised) context. */
  readonly fingerprint: string;
  /** The speculated (normalised) context; diagnostics only (`specDiff`). */
  readonly ctx: SpeakerContext;
  private readonly items: LlmStreamItem[] = [];
  private status: "running" | "done" | "error" | "aborted" = "running";
  private failure: unknown;
  private adopted = false;
  private dropped = false;
  private usage: SpecUsage | undefined;
  private wake: (() => void) | undefined;
  private readonly abort = new AbortController();
  private readonly marks: SpecMarks;
  private readonly finished: Promise<void>;
  private readonly unlinkTurn: () => void;

  /**
   * Start the call at once (eager pump; nothing is read out).
   * @param args Speaker, normalised context, its fingerprint, turn signal, clock and t0.
   * @param args.speaker The session's Speaker.
   * @param args.ctx The speculated context, already normalised.
   * @param args.fingerprint Its fingerprint.
   * @param args.signal The turn's abort signal (barge-in / cancel); aborts the call.
   * @param args.now Clock.
   * @param args.t0 `now()` when respond() was called.
   */
  constructor(args: { speaker: Speaker; ctx: SpeakerContext; fingerprint: string; signal?: AbortSignal; now: () => number; t0: number }) {
    this.ctx = args.ctx;
    this.fingerprint = args.fingerprint;
    const { signal, now, t0 } = args;
    /** Forward the turn's abort. */
    const onTurnAbort = (): void => this.abort.abort(signal?.reason);
    if (signal?.aborted) this.abort.abort(signal.reason);
    else signal?.addEventListener("abort", onTurnAbort, { once: true });
    this.unlinkTurn = () => signal?.removeEventListener("abort", onTurnAbort);
    this.marks = { specRequest: now() - t0 };
    this.finished = this.pump(args.speaker, now, t0);
  }

  /**
   * Run the Speaker into the private buffer.
   * @param speaker Speaker.
   * @param now Clock.
   * @param t0 Turn start.
   * @returns Resolves when the call ended (never rejects).
   */
  private async pump(speaker: Speaker, now: () => number, t0: number): Promise<void> {
    let raw = "";
    try {
      for await (const item of speaker.stream(this.ctx, this.abort.signal)) {
        if (this.abort.signal.aborted) break;
        if (item.type === "delta") {
          if (this.marks.specFirstToken === undefined && item.text) this.marks.specFirstToken = now() - t0;
          raw += item.text;
          if (this.marks.specFirstSentence === undefined && SENTENCE_END.test(raw)) this.marks.specFirstSentence = now() - t0;
        } else {
          const u = this.usage ?? { inputTokens: 0, outputTokens: 0 };
          u.inputTokens += item.inputTokens;
          u.outputTokens += item.outputTokens;
          if (item.cachedTokens !== undefined) u.cachedTokens = (u.cachedTokens ?? 0) + item.cachedTokens;
          this.usage = u;
        }
        if (!this.dropped) this.items.push(item); // a dropped call is only drained for its usage
        this.wake?.();
      }
      if (this.marks.specFirstSentence === undefined && raw.trim() && !this.abort.signal.aborted) {
        this.marks.specFirstSentence = now() - t0; // the stream end completes the last sentence
      }
      this.status = this.abort.signal.aborted ? "aborted" : "done";
    } catch (err) {
      this.failure = err;
      this.status = this.abort.signal.aborted ? "aborted" : "error";
    } finally {
      this.unlinkTurn();
      this.wake?.();
    }
  }

  /** @returns The call's state so far: `running`, `done`, `error` or `aborted`. */
  get state(): "running" | "done" | "error" | "aborted" {
    // An abort counts at once, before the pump has noticed it (the verdict may come first).
    return this.status === "running" && this.abort.signal.aborted ? "aborted" : this.status;
  }

  /** @returns True if `adopt()` may still be called (not dropped, adopted, failed or aborted). */
  adoptable(): boolean {
    const state = this.state;
    return !this.adopted && !this.dropped && (state === "running" || state === "done");
  }

  /** @returns A copy of the marks so far. */
  timings(): SpecMarks {
    return { ...this.marks };
  }

  /**
   * Keep the speculation: a one-shot Speaker that yields every buffered item, then the rest of the call. Only after a
   * positive verdict (equal fingerprints). The reply's signal now aborts the call.
   * @param replySignal The reply's abort signal (commit, barge-in).
   * @returns A Speaker whose `stream` ignores its arguments and may be called once (a second call throws: it would
   *   replay the text from the start).
   * @throws If the speculation is not adoptable.
   */
  adopt(replySignal: AbortSignal): Speaker {
    if (!this.adoptable()) throw new Error("speculation not adoptable");
    this.adopted = true;
    if (replySignal.aborted) this.abort.abort(replySignal.reason);
    else replySignal.addEventListener("abort", () => this.abort.abort(replySignal.reason), { once: true });
    /**
     * The buffered items, then the live ones; rethrows the call's error at the end.
     * @returns The items.
     */
    const replay = async function* (this: SpeculativeSpeech): AsyncIterable<LlmStreamItem> {
      let i = 0;
      for (;;) {
        if (i < this.items.length) {
          yield this.items[i++]!;
          continue;
        }
        if (this.status !== "running") {
          if (this.status === "error") throw this.failure;
          return;
        }
        await new Promise<void>((resolve) => (this.wake = resolve));
        this.wake = undefined;
      }
    }.bind(this);
    let read = false;
    return {
      stream: () => {
        if (read) throw new Error("adopted speculation can be read once");
        read = true;
        return replay();
      },
    };
  }

  /**
   * Discard the speculation (no-op after `adopt()`). The buffered text is thrown away; the call runs on to its end so
   * its usage is known (`wasted()`), unless the turn is aborted.
   * @returns Nothing.
   */
  drop(): void {
    if (this.adopted || this.dropped) return;
    this.dropped = true;
    this.items.length = 0;
  }

  /**
   * Usage of the call if it has already ended (for `SpeculationLog.wasted` of a dropped one), without waiting: the
   * Encounter waits only briefly for `reply.done`, so the reply result must not wait for a drained call.
   * @returns The usage, or undefined while the call still runs (or when it failed before its usage item).
   */
  endedUsage(): SpecUsage | undefined {
    return this.status !== "running" && this.usage ? { ...this.usage } : undefined;
  }

  /**
   * Usage of the call once it ended.
   * @param waitMs Longest wait for the call to end.
   * @returns The usage, or undefined when it did not arrive in time (or the call failed before it).
   */
  async wasted(waitMs: number): Promise<SpecUsage | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.finished, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    clearTimeout(timer);
    return this.usage ? { ...this.usage } : undefined;
  }
}

/**
 * Start a speculation on a context, if the Speaker can be compared (`fingerprint`).
 * @param args Speaker, the speculated context, strictness, turn signal, clock and t0.
 * @param args.speaker The session's Speaker.
 * @param args.ctx The speculated context (built from the rule plan).
 * @param args.strictness Predicate strictness.
 * @param args.signal The turn's abort signal.
 * @param args.now Clock.
 * @param args.t0 `now()` when respond() was called.
 * @returns The running speculation, or undefined when the Speaker has no fingerprint or it threw.
 */
export function startSpeculation(args: {
  speaker: Speaker;
  ctx: SpeakerContext;
  strictness: SpecStrictness;
  signal?: AbortSignal;
  now: () => number;
  t0: number;
}): SpeculativeSpeech | undefined {
  const { speaker } = args;
  if (!speaker.fingerprint) return undefined;
  const ctx = normaliseForSpec(args.ctx, args.strictness);
  let fingerprint: string;
  try {
    fingerprint = speaker.fingerprint(ctx);
  } catch {
    return undefined;
  }
  return new SpeculativeSpeech({ speaker, ctx, fingerprint, ...(args.signal ? { signal: args.signal } : {}), now: args.now, t0: args.t0 });
}

/**
 * Per-session breaker (#218): after a full window of speculated turns with fewer than `minHits` kept, speculation
 * stays off for the rest of the session. `kept` counts as a hit; `mismatch`, and an aborted or failed call whose
 * request also differed, as a miss; an aborted or failed call with an equal request does not count.
 */
export class SpecBreaker {
  private readonly recent: boolean[] = [];
  private off = false;

  /**
   * @param window Turns looked at (default `SPEC_BREAKER_WINDOW`).
   * @param minHits Hits needed in a full window (default `SPEC_BREAKER_MIN_HITS`).
   */
  constructor(
    private readonly window = SPEC_BREAKER_WINDOW,
    private readonly minHits = SPEC_BREAKER_MIN_HITS,
  ) {}

  /** @returns True while speculation is allowed. */
  get open(): boolean {
    return !this.off;
  }

  /**
   * Whether recording this outcome would turn speculation off (the same rule as `record`, without recording), so the
   * event can go onto the reply before the turn is registered.
   * @param hit True when the speculation was kept.
   * @returns True if `record(hit)` would return true now.
   */
  wouldTrip(hit: boolean): boolean {
    if (this.off) return false;
    const next = [...this.recent, hit].slice(-this.window);
    return next.length >= this.window && next.filter(Boolean).length < this.minHits;
  }

  /**
   * Record a speculated turn.
   * @param hit True when the speculation was kept.
   * @returns True if this record turned speculation off (event `spec_off:low_hit_rate`, once).
   */
  record(hit: boolean): boolean {
    if (this.off) return false;
    this.recent.push(hit);
    if (this.recent.length > this.window) this.recent.shift();
    if (this.recent.length < this.window) return false;
    if (this.recent.filter(Boolean).length >= this.minHits) return false;
    this.off = true;
    return true;
  }
}
