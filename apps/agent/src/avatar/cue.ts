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
import { MIN_CUE_INTENSITY } from "@vip/engine";
import { voice } from "@livekit/agents";
import { ReadableStream } from "node:stream/web";

/**
 * Below this intensity no cue is sent (the avatar keeps its neutral baseline). It is the engine's `MIN_CUE_INTENSITY`
 * (#157, D-CM64; imported since #189 so the two floors cannot drift): its positive cues come out at 0.20–0.24 for
 * stoic / low-expressiveness styles, and a higher floor here would silently drop them.
 */
export const CUE_MIN_INTENSITY: number = MIN_CUE_INTENSITY;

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
 * Put a cue tag in front of a transcript stream (into the first chunk, keeping a TimedString's fields). Note (#93 CP2
 * review): with an audio output, RoomIO's TranscriptionSynchronizer re-sends the transcript word by word, so on the
 * wire the tag arrives as its own word / JSON line (`{"text":"[warm]","end_time":…}`) before the reply's first word,
 * whichever way it is attached here. Anam reads it from there (confirmed by eye on 2026-11-28).
 * @param input The transcription node's output.
 * @param tag From `cueTagFor`; `""` passes the stream through unchanged.
 * @param onSent Called once when the tag went out (logging).
 * @returns The stream with the tag in front of its first chunk; an empty transcript stays empty (no lone tag).
 */
export function withCueTag(input: ReadableStream<Chunk>, tag: string, onSent?: () => void): ReadableStream<Chunk> {
  if (!tag) return input;
  let sent = false;
  const reader = input.getReader();
  return new ReadableStream<Chunk>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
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
