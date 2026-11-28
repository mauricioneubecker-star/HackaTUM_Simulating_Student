/**
 * segmentAudio (#75 step 4): timed transcripts on each sentence's first frame (#92), so LiveKit's aligned-transcript
 * path (session TTS = `tts.StreamAdapter`) gets the reply text for the transcript and the heard text.
 */
import { USERDATA_TIMED_TRANSCRIPT, voice, type tts as lkTts } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { describe, expect, it } from "vitest";
import { segmentAudio, type SegmentLike } from "../src/pipelines/cascade/segmentAudio.js";

/**
 * Fake ChunkedStream: `n` frames of `ms` milliseconds each (24 kHz mono silence).
 * @param n Frame count.
 * @param ms Frame length in ms.
 * @returns The stream stand-in.
 */
function fakeStream(n: number, ms: number): lkTts.ChunkedStream {
  const samples = (24_000 * ms) / 1000;
  return {
    error: undefined,
    close(): void {},
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < n; i++) yield { frame: new AudioFrame(new Int16Array(samples), 24_000, 1, samples) };
    },
  } as unknown as lkTts.ChunkedStream;
}

/**
 * @param segs Sentences.
 * @returns Them as an async iterable.
 */
async function* iter(segs: SegmentLike[]): AsyncIterable<SegmentLike> {
  yield* segs;
}

describe("segmentAudio timed transcripts (#92)", () => {
  it("#92: labels the first frame of each sentence with its text and start time; a sentence without audio is not labelled", async () => {
    // "A." 3 × 100 ms, "Silent." no audio, "C." 2 × 50 ms.
    const audio = { "A.": fakeStream(3, 100), "Silent.": fakeStream(0, 100), "C.": fakeStream(2, 50) };
    const out = segmentAudio(iter([{ text: "A." }, { text: "Silent." }, { text: "C." }]), (s) => audio[s.text as keyof typeof audio]);
    const labels: (voice.TimedString[] | undefined)[] = [];
    for await (const f of out.frames) labels.push(f.userdata[USERDATA_TIMED_TRANSCRIPT] as voice.TimedString[] | undefined);
    expect(labels).toHaveLength(5);
    expect(labels.map((l) => l?.map((t) => [t.text, Number(t.startTime?.toFixed(3))]))).toEqual([
      [["A.", 0]],
      undefined,
      undefined,
      [[" C.", 0.3]],
      undefined,
    ]);
    expect(labels[0]?.every((t) => voice.isTimedString(t))).toBe(true);
  });
});
