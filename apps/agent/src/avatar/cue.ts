/**
 * #93 CP2: the brain's emotion as an Anam Director Notes cue. Since §5 0.2.0 (#94) every `EmotionLabel` except
 * `neutral` is an Anam cue name, so the label goes 1:1 into a `[label]` tag. Anam reads the tags from the agent's
 * `lk.transcription` stream (https://anam.ai/docs/integrations/livekit/configuration): the tag is put in front of a
 * reply's transcript only, never into the TTS input (it would be read aloud), and stripped again from the heard text
 * before the commit and from the web's subtitles. A cue lasts until the next cue or the end of the turn (Anam), so one
 * tag per reply is enough. Anam ignores intensity, so faint moods (< CUE_MIN_INTENSITY) send no tag and the avatar
 * stays on its baseline (e.g. Frank's resting `concerned` 0.17).
 */
import { EMOTION_LABELS, type EmotionLabel } from "@vip/shared";
import { voice } from "@livekit/agents";
import { ReadableStream } from "node:stream/web";

/** Below this intensity no cue is sent (the avatar keeps its neutral baseline). */
export const CUE_MIN_INTENSITY = 0.3;

/** Matches one of our cue tags plus the space after it (any label, anywhere). */
const CUE_TAG = new RegExp(`\\[(?:${EMOTION_LABELS.join("|")})\\]\\s?`, "g");

/**
 * The cue tag for a reply's emotion.
 * @param emotion Label and intensity of the reply (`patient_emotion`).
 * @returns `"[label] "`, or `""` for `neutral` or a faint mood.
 */
export function cueTagFor(emotion: { label: EmotionLabel; intensity: number } | undefined): string {
  if (!emotion || emotion.label === "neutral" || !(emotion.intensity >= CUE_MIN_INTENSITY)) return "";
  return `[${emotion.label}] `;
}

/**
 * Remove our cue tags from a text (heard text before the commit, subtitles).
 * @param text Text that may carry tags.
 * @returns The text without them.
 */
export function stripCueTags(text: string): string {
  return text.replace(CUE_TAG, "");
}

/** A transcript chunk as LiveKit's transcription node passes it. */
type Chunk = string | voice.TimedString;

/**
 * Put a cue tag in front of a transcript stream. The tag goes into the first chunk itself, keeping that chunk's timing
 * (a TimedString keeps its `startTime` / `endTime`), because Anam reads TTS-aligned, timed transcripts; an untimed
 * extra chunk was not visibly applied in the first live run.
 * @param input The transcription node's output.
 * @param tag From `cueTagFor`; `""` passes the stream through unchanged.
 * @param onSent Called once when the tag went out (logging).
 * @returns The stream with the tag in front of its first chunk (a lone tag if the stream is empty).
 */
export function withCueTag(input: ReadableStream<Chunk>, tag: string, onSent?: () => void): ReadableStream<Chunk> {
  if (!tag) return input;
  let sent = false;
  const reader = input.getReader();
  return new ReadableStream<Chunk>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        if (!sent) {
          sent = true;
          controller.enqueue(tag);
          onSent?.();
        }
        controller.close();
        return;
      }
      if (sent) {
        controller.enqueue(value);
        return;
      }
      sent = true;
      controller.enqueue(
        typeof value === "string"
          ? tag + value
          : voice.createTimedString({
              text: tag + value.text,
              ...(value.startTime !== undefined ? { startTime: value.startTime } : {}),
              ...(value.endTime !== undefined ? { endTime: value.endTime } : {}),
              ...(value.confidence !== undefined ? { confidence: value.confidence } : {}),
              ...(value.startTimeOffset !== undefined ? { startTimeOffset: value.startTimeOffset } : {}),
            }),
      );
      onSent?.();
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
