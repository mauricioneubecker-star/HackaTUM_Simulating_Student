/**
 * Per-sentence TTS pipeline (#75 step 4): synthesize every sentence of a reply with its own request, start each request
 * as soon as the sentence arrives (prefetch, so first-audio latency is the first sentence's alone) and hand out the
 * audio frames strictly in sentence order, whatever order the requests finish in.
 *
 * Transcript (#92): the first frame of every sentence carries the sentence's text as a LiveKit timed transcript
 * (`frame.userdata[USERDATA_TIMED_TRANSCRIPT]`, start time = audio duration emitted before it), exactly like LiveKit's
 * own `tts.StreamAdapter` does (agents 1.11.0 `dist/tts/stream_adapter.js:163-172`). The session TTS is a
 * StreamAdapter, so it reports `capabilities.alignedTranscript` and LiveKit feeds the transcription node from these
 * timed transcripts only, not from the reply text (`dist/voice/agent_activity.js:3118-3149`,
 * `dist/voice/generation.js:765-769`). Plain `synthesize()` frames carry none, so without them the transcript, the
 * assistant item and with it the Encounter's commit (heard text) stayed empty.
 */
import { USERDATA_TIMED_TRANSCRIPT, voice, type tts as lkTts } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { isAbortError } from "../../abort.js";

/** One sentence as `PatientReply.segments` yields it (the fields this pipeline reads). */
export interface SegmentLike {
  text: string;
  instructions?: string;
}

/** Starts the synthesis of one sentence; `signal` aborts it (barge-in / cleanup). */
export type StartSynthesis = (segment: SegmentLike, signal: AbortSignal) => lkTts.ChunkedStream;

/** Audio of one sentence, filled by its own reader task. */
interface Entry {
  /** The sentence's text (carried by its first frame as the timed transcript). */
  text: string;
  stream: lkTts.ChunkedStream;
  frames: AudioFrame[];
  done: boolean;
  error: Error | undefined;
}

/** Ordered frames of a reply's sentences plus the handle to stop everything. */
export interface SegmentAudio {
  /** Frames of all sentences, in sentence order. Throws the first real (non-abort) failure after the frames before it. */
  frames: AsyncIterable<AudioFrame>;
  /** Abort all requests, close all streams, stop reading the segments. Idempotent; never throws. */
  close(): void;
}

/**
 * Build the ordered per-sentence audio of a reply.
 * @param segments The reply's sentences (consumed once, read at once in the background).
 * @param start Starts one sentence's synthesis (the agent builds it from the adapter's `forSegment`).
 * @returns The ordered frame iterable and `close`.
 */
export function segmentAudio(segments: AsyncIterable<SegmentLike>, start: StartSynthesis): SegmentAudio {
  const abort = new AbortController();
  const entries: Entry[] = [];
  let segmentsEnded = false;
  let segmentsError: unknown;
  let closed = false;
  let waiter: (() => void) | undefined;
  const wake = (): void => {
    const w = waiter;
    waiter = undefined;
    w?.();
  };

  /** Read one sentence's stream into its buffer. */
  const read = async (e: Entry): Promise<void> => {
    try {
      for await (const chunk of e.stream) e.frames.push(chunk.frame);
      if (e.stream.error && !closed && !isAbortError(e.stream.error)) e.error = e.stream.error;
    } catch (err) {
      if (!closed && !isAbortError(err)) e.error = err instanceof Error ? err : new Error(String(err));
    } finally {
      e.done = true;
      wake();
    }
  };

  const iterator = segments[Symbol.asyncIterator]();
  void (async () => {
    try {
      for (;;) {
        const r = await iterator.next();
        if (r.done || closed) break;
        if (!r.value.text.trim()) continue; // nothing to say (tags only)
        const entry: Entry = { text: r.value.text.trim(), stream: start(r.value, abort.signal), frames: [], done: false, error: undefined };
        entries.push(entry);
        void read(entry);
        wake();
      }
    } catch (e) {
      if (!closed && !isAbortError(e)) segmentsError = e;
    } finally {
      segmentsEnded = true;
      wake();
    }
  })();

  async function* frames(): AsyncGenerator<AudioFrame> {
    let at = 0;
    /** Seconds of audio handed out so far (start time of the next timed transcript). */
    let emitted = 0;
    /** Index of the last sentence whose first frame was handed out (its text went with that frame). */
    let labelled = -1;
    for (;;) {
      const e = entries[at];
      if (e) {
        const f = e.frames.shift();
        if (f) {
          if (labelled < at) {
            // A sentence that produced no audio is not labelled at all: it was never heard.
            const text = (labelled >= 0 ? " " : "") + e.text;
            f.userdata[USERDATA_TIMED_TRANSCRIPT] = [voice.createTimedString({ text, startTime: emitted })];
            labelled = at;
          }
          if (f.sampleRate > 0) emitted += f.samplesPerChannel / f.sampleRate;
          yield f;
          continue;
        }
        if (e.error) throw e.error;
        if (e.done) {
          at++;
          continue;
        }
      } else if (segmentsEnded) {
        if (segmentsError) throw segmentsError instanceof Error ? segmentsError : new Error(String(segmentsError));
        return;
      }
      if (closed) return;
      await new Promise<void>((r) => (waiter = r));
    }
  }

  return {
    frames: frames(),
    close(): void {
      if (closed) return;
      closed = true;
      abort.abort();
      for (const e of entries) e.stream.close();
      void Promise.resolve(iterator.return?.()).catch(() => {});
      wake();
    },
  };
}
