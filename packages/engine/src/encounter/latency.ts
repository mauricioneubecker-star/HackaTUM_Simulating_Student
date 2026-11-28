/**
 * Per-turn latency assembly (T-CM6 S1.0b; CONTRACTS §2 0.3.3, §5 0.1.6; docs/build/README.md §9 hop table).
 *
 * The Encounter is the one assembler of `TurnLatency`. All marks are ms since t0 (end of student speech in voice,
 * request arrival in text / CLI). Sources:
 *   - Encounter:  `brainStart` (turn() entry), `firstSentenceReady` / `replyEnd` and the first delta (wrapped text)
 *   - engine:     `ReplyResult.timings.marks` (ms since respond()), shifted onto t0 by `brainStart`
 *   - transport:  `extra.latency.marks` (`eou`, `transcriptFinal`, `ttsRequest`, `ttsFirstAudio`, `firstAudio`)
 * Hop fields are differences of marks; a hop whose marks are missing stays absent (never guessed). Explicit hop
 * fields passed by the transport (e.g. `sttMs`, `ttsFirstAudioMs`, `firstAudioMs`) win over derived ones.
 *
 * `brainStart` = when the Encounter calls the engine, i.e. after the pending-commit rule; so `handoffMs` (t0 →
 * brainStart) includes that wait (≤ `pendingCommitWaitMs`) on top of transport + queueing time. Engine marks are
 * relative to the engine call, so this is the instant they must be shifted by.
 */

import type { LatencyMarkName, ReplyResult, TurnLatency, TurnLogLine } from "@vip/shared";

/** Epoch-ms observations of the Encounter's wrapped reply stream. */
export interface StreamTimes {
  /** First non-empty text delta. */
  firstDelta?: number;
  /** First complete sentence available (sentence end seen, or stream end). */
  firstSentenceReady?: number;
  /** Stream ran to completion (not set when aborted). */
  replyEnd?: number;
}

/** Inputs of `assembleTurnLatency`. */
export interface AssembleLatencyInput {
  /** t0 of the turn, epoch ms. */
  t0: number;
  /** When the Encounter called the engine (turn()/open() entry), epoch ms. */
  brainStart: number;
  /** Engine result, if it arrived. An aborted result contributes no `replyEnd` (the reply was never completed). */
  result?: Pick<ReplyResult, "timings"> & Partial<Pick<ReplyResult, "aborted">>;
  /** Encounter's own stream observations. */
  stream: StreamTimes;
  /** Transport measurements (marks and explicit hop fields). */
  extra?: Partial<TurnLatency>;
  /** Turn-log mode: in text / cli / eval the first delta stands in for the first audio. */
  mode: TurnLogLine["mode"];
}

type Marks = Partial<Record<LatencyMarkName, number>>;

/**
 * Difference of two marks, or undefined if either is missing.
 * @param marks Marks in ms since t0.
 * @param from Start mark.
 * @param to End mark.
 * @returns `marks[to] - marks[from]` or undefined.
 */
function hop(marks: Marks, from: LatencyMarkName, to: LatencyMarkName): number | undefined {
  const a = marks[from];
  const b = marks[to];
  return a === undefined || b === undefined ? undefined : b - a;
}

/**
 * Copy only defined values (keeps "absent" absent instead of `undefined` keys in the JSON line).
 * @param obj Object with possibly undefined values.
 * @returns Object without undefined values.
 */
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Assemble one turn's `TurnLatency` from Encounter, engine and transport observations.
 * @param input Times and measurements of the turn.
 * @returns The latency for `TurnLogLine.latency` / `turn_debug`.
 */
export function assembleTurnLatency(input: AssembleLatencyInput): TurnLatency {
  const { t0, brainStart, result, stream, extra, mode } = input;
  const since = (epoch: number | undefined): number | undefined =>
    epoch === undefined ? undefined : Math.round(epoch - t0);
  const timings = result?.timings;
  const handoff = brainStart - t0;

  const marks: Marks = { brainStart: Math.round(handoff) };
  for (const [name, ms] of Object.entries(timings?.marks ?? {}))
    if (ms !== undefined && !(name === "replyEnd" && result?.aborted))
      marks[name as LatencyMarkName] = Math.round(handoff + ms);
  if (stream.firstSentenceReady !== undefined) marks.firstSentenceReady = since(stream.firstSentenceReady);
  if (stream.replyEnd !== undefined) marks.replyEnd = since(stream.replyEnd);
  if (mode !== "voice" && stream.firstDelta !== undefined) marks.firstAudio = since(stream.firstDelta);
  for (const [name, ms] of Object.entries(extra?.marks ?? {}))
    if (ms !== undefined) marks[name as LatencyMarkName] = Math.round(ms);

  const actorFirstToken = timings?.speakerFirstTokenMs ?? hop(marks, "actorRequest", "actorFirstToken");
  const derived: TurnLatency = compact({
    analyzeMs: timings?.analyzeMs ?? 0,
    planMs: timings?.planMs ?? 0,
    endpointingMs: marks.eou,
    sttMs: marks.transcriptFinal,
    handoffMs: marks.brainStart,
    brainMs: timings?.brainMs ?? hop(marks, "brainStart", "brainEnd"),
    guardMs: timings?.guardMs ?? hop(marks, "brainEnd", "guardEnd"),
    llmFirstTokenMs: actorFirstToken,
    actorFirstTokenMs: actorFirstToken,
    firstSentenceMs: hop(marks, "actorRequest", "firstSentenceReady"),
    ttsFirstAudioMs: hop(marks, "ttsRequest", "ttsFirstAudio"),
    firstAudioMs: marks.firstAudio,
    totalMs: marks.replyEnd,
    marks,
  });
  const { marks: _transportMarks, ...explicit } = extra ?? {};
  return { ...derived, ...compact(explicit) };
}

/** Sentence end: terminal punctuation (optionally closed by a quote/bracket) followed by whitespace. */
const SENTENCE_END = /[.!?…]["')\]]?\s/;

/**
 * Whether accumulated reply text already contains one complete sentence.
 * @param text Text streamed so far.
 * @returns True once a sentence end followed by whitespace was seen.
 */
export function hasCompleteSentence(text: string): boolean {
  return SENTENCE_END.test(text);
}
