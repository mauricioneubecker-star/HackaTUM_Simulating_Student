/** Per-provider voice map for pipeline A (D-CM13 style): persona `voice.ttsVoice` (OpenAI TTS list) to a realtime voice id. */

/** Voice ids the OpenAI Realtime API accepts (alloy, ash, ballad, coral, echo, sage, shimmer, verse; marin, cedar; the latter two also work for gpt-4o-mini-tts since #75 (was "realtime-only")). */
export const REALTIME_VOICES = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"] as const;

/** Voice used when the persona voice has no realtime counterpart. */
export const DEFAULT_REALTIME_VOICE = "marin";

/** TTS voices the realtime list lacks, mapped to the closest realtime voice. */
const TTS_TO_REALTIME: Readonly<Record<string, string>> = {
  fable: "verse",
  nova: "coral",
  onyx: "cedar",
};

/**
 * Map a persona's TTS voice to a realtime voice id. The voice is fixed for the whole session (the Realtime API cannot
 * change it once audio was produced); tone per reply comes from the speakerPrompt text.
 * @param ttsVoice Persona `voice.ttsVoice` (OpenAI TTS voice name).
 * @returns A realtime voice id: the same name if realtime has it, the mapped neighbour for fable / nova / onyx,
 *   else {@link DEFAULT_REALTIME_VOICE}.
 */
export function realtimeVoiceFor(ttsVoice: string): string {
  const v = ttsVoice.trim().toLowerCase();
  if ((REALTIME_VOICES as readonly string[]).includes(v)) return v;
  return TTS_TO_REALTIME[v] ?? DEFAULT_REALTIME_VOICE;
}
