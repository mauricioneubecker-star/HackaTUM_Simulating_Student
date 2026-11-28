/**
 * Speaker stream → MarkupParser → clean text deltas (T-CM2 S1.4a, brief §4.4 step 6; timings S1.4d).
 *
 * The Speaker is pumped eagerly into a buffer, so `done` resolves even if nobody reads `text` and the actor marks
 * measure the model, not the consumer. One consumer per reply. A Speaker or parser error ends the reply as aborted with
 * event `speaker_error` (`done` never rejects); reading `text` rethrows the error, so callers see it. `completed()`
 * tells commit whether every planned sentence was generated (a release without a ref counts as heard only then).
 */
import type { LlmStreamItem, MarkupParser, ParsedSentence, ReplyResult, Speaker, SpeakerContext } from "@vip/shared";
import { CANARY_LEAK_EVENT } from "../speaker/canary.js";

/** Timings and log fields already known before the Speaker starts. */
export interface ReplyBase {
  analyzeMs: number;
  planMs: number;
  brainMs: number;
  guardMs: number;
  marks: { brainEnd: number; guardEnd: number };
  /** Turn events so far; the stream appends `speaker_error` on failure. */
  events: string[];
  director?: ReplyResult["director"];
  /** The turn's TurnFlagger flags (tutor/debug only, #49); copied into `ReplyResult.flags`. */
  flags?: ReplyResult["flags"];
}

/** A running reply. */
export interface ReplyRun {
  text: AsyncIterable<string>;
  done: Promise<ReplyResult>;
  /** Sentences parsed so far (commit may run before the stream ended). */
  sentences(): ParsedSentence[];
  /** Clean text so far. */
  clean(): string;
  /** True once the Speaker stream ran to its end without abort or error (every planned sentence was generated). */
  completed(): boolean;
}

/**
 * Start a reply: stream the Speaker through the parser.
 * @param args Speaker, context, parser, abort signal, clock, t0 (= `now()` when respond() was called), base timings,
 *   optional canary leak counter.
 * @returns The running reply.
 */
export function startReply(args: {
  speaker: Speaker;
  ctx: SpeakerContext;
  parser: MarkupParser;
  signal: AbortSignal;
  now: () => number;
  t0: number;
  base: ReplyBase;
  /** Sentences the canary cut so far (D-CM33 b, #49); more than 0 at the end adds `canary_leak`. */
  canaryLeaks?: () => number;
}): ReplyRun {
  const { speaker, ctx, parser, signal, now, t0, base, canaryLeaks } = args;
  const chunks: string[] = [];
  let finished = false;
  let completedCleanly = false;
  let failure: unknown;
  let wake: (() => void) | undefined;
  let raw = "";
  let clean = "";
  const usage: ReplyResult["usage"] = { inputTokens: 0, outputTokens: 0 };
  const marks: NonNullable<ReplyResult["timings"]["marks"]> = { ...base.marks };

  /**
   * Buffer clean text for the consumer.
   * @param c Clean delta.
   * @returns Nothing.
   */
  const push = (c: string): void => {
    if (!c) return;
    clean += c;
    chunks.push(c);
    wake?.();
  };

  /**
   * Pump the Speaker to the end (or abort / error) and build the result.
   * @returns The reply result.
   */
  const pump = async (): Promise<ReplyResult> => {
    const tRequest = now();
    marks.actorRequest = tRequest - t0;
    let tFirst: number | undefined;
    try {
      for await (const item of speaker.stream(ctx, signal) as AsyncIterable<LlmStreamItem>) {
        if (signal.aborted) break;
        if (item.type === "delta") {
          if (tFirst === undefined && item.text) {
            tFirst = now();
            marks.actorFirstToken = tFirst - t0;
          }
          raw += item.text;
          push(parser.push(item.text));
        } else {
          usage.inputTokens += item.inputTokens;
          usage.outputTokens += item.outputTokens;
          if (item.cachedTokens !== undefined) usage.cachedTokens = (usage.cachedTokens ?? 0) + item.cachedTokens;
        }
      }
      push(parser.end());
    } catch (err) {
      if (!signal.aborted) failure = err;
    }
    let sentences: ParsedSentence[] = [];
    try {
      sentences = parser.sentences();
    } catch (err) {
      failure ??= err; // `done` never rejects
    }
    const tEnd = now();
    marks.replyEnd = tEnd - t0;
    const aborted = signal.aborted || failure !== undefined;
    completedCleanly = !aborted;
    finished = true;
    wake?.();
    return {
      raw,
      clean,
      sentences,
      aborted,
      usage,
      events: [
        ...base.events,
        ...(failure !== undefined ? ["speaker_error"] : []),
        ...(canaryLeaks && canaryLeaks() > 0 ? [CANARY_LEAK_EVENT] : []),
      ],
      ...(base.director ? { director: base.director } : {}),
      ...(base.flags ? { flags: base.flags.map((f) => ({ ...f })) } : {}),
      timings: {
        analyzeMs: base.analyzeMs,
        planMs: base.planMs,
        brainMs: base.brainMs,
        guardMs: base.guardMs,
        ...(tFirst !== undefined ? { speakerFirstTokenMs: tFirst - tRequest } : {}),
        speakerTotalMs: tEnd - tRequest,
        marks,
      },
    };
  };

  /**
   * The consumer's view: buffered clean deltas until the stream ends or the turn is aborted.
   * @returns Async iterable of clean deltas.
   */
  async function* text(): AsyncIterable<string> {
    let i = 0;
    for (;;) {
      if (signal.aborted) return;
      if (i < chunks.length) {
        yield chunks[i++]!;
        continue;
      }
      if (finished) {
        if (failure !== undefined) throw failure;
        return;
      }
      await new Promise<void>((resolve) => (wake = resolve));
      wake = undefined;
    }
  }

  signal.addEventListener("abort", () => wake?.(), { once: true });
  return {
    text: text(),
    done: pump(),
    sentences: () => parser.sentences(),
    clean: () => clean,
    completed: () => completedCleanly,
  };
}

/**
 * An already finished reply without Speaker output (external speaker, CONTRACTS §5 0.1.3).
 * @param args Clock, t0 and base timings.
 * @returns The (empty) reply.
 */
export function emptyReply(args: { now: () => number; t0: number; base: ReplyBase }): ReplyRun {
  const { base } = args;
  const end = args.now() - args.t0;
  const result: ReplyResult = {
    raw: "",
    clean: "",
    sentences: [],
    aborted: false,
    usage: { inputTokens: 0, outputTokens: 0 },
    events: [...base.events],
    ...(base.director ? { director: base.director } : {}),
    ...(base.flags ? { flags: base.flags.map((f) => ({ ...f })) } : {}),
    timings: {
      analyzeMs: base.analyzeMs,
      planMs: base.planMs,
      brainMs: base.brainMs,
      guardMs: base.guardMs,
      speakerTotalMs: 0,
      marks: { ...base.marks, replyEnd: end },
    },
  };
  /**
   * Yields nothing.
   * @returns Empty async iterable.
   */
  async function* none(): AsyncIterable<string> {
    // the words come from the external speech model
  }
  return { text: none(), done: Promise.resolve(result), sentences: () => [], clean: () => "", completed: () => true };
}
