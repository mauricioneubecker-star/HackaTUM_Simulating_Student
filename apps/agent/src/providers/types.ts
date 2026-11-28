import type { stt, tts } from "@livekit/agents";
import type { EmotionLabel, PatientReply, Unit, VoiceProfile } from "@vip/shared";

/**
 * What an adapter gets of a reply: `tts` (OpenAI's view, `voice` is the persona's `ttsVoiceId`) and, optionally, the
 * provider-neutral emotion of the reply (`EncounterReply.emotion`, D-CM13; ElevenLabs maps it to voice settings).
 * `emotion` is absent for the session-start TTS.
 */
export interface TtsReplyInput {
  tts: PatientReply["tts"];
  emotion?: { label: EmotionLabel; intensity: Unit };
}

/**
 * Per-reply TTS factory (D-CM13). The agent's `ttsNode` asks for one TTS per reply so that
 * provider-specific per-reply settings (OpenAI `instructions`) can be applied.
 *
 * Aborts are not errors (#3): cancelling a reply's request on barge-in / interruption must never surface as a TTS
 * `error` event (LiveKit 1.11 closes the session after more than 3 non-recoverable `tts_error`s). `createVoiceProviders`
 * guarantees this for every registered provider by wrapping the adapter (`quietTtsAdapter`, `quietAborts.ts`), so a
 * provider needs no own abort handling; code that builds a provider without `createVoiceProviders` must wrap it too.
 * The same holds for {@link SttFactory} (`quietSttFactory`).
 */
export interface TtsAdapter {
  /**
   * Return the TTS instance for one reply. Instances are cached by voice, instructions and speed.
   * @param reply The reply whose `tts` settings (and, for providers that use it, `emotion`) are applied.
   * @param voice The persona's voice profile.
   * @returns A LiveKit TTS ready for `session.tts` / `ttsNode`.
   */
  forReply(reply: TtsReplyInput, voice: VoiceProfile): tts.TTS;

  /**
   * Optional (#75 step 4): per-sentence synthesis. Return a TTS instance for ONE sentence with its own `instructions`
   * (voice and speed come from `reply.tts`, as in `forReply`). Unlike `forReply` the instance is NOT wrapped in a
   * `StreamAdapter`: the agent calls `synthesize(text)` once per sentence, so it can start the next sentence's request
   * while the previous one is still being heard. Instances are cached by voice, instructions and speed. An adapter
   * without this method gets the one-TTS-per-reply path (`forReply`).
   * @param reply The reply whose `tts.voice` / `tts.speed` apply.
   * @param instructions TTS instructions of this sentence (`segment.instructions ?? reply.tts.instructions`).
   * @param voice The persona's voice profile.
   * @returns A LiveKit TTS whose `synthesize(text)` is called per sentence.
   */
  forSegment?(reply: TtsReplyInput, instructions: string, voice: VoiceProfile): tts.TTS;
}

/** Builds a fresh LiveKit STT instance (one per session). */
export type SttFactory = () => stt.STT;
