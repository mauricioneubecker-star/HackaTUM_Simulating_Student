import type { stt, tts } from "@livekit/agents";
import type { PatientReply, VoiceProfile } from "@vip/shared";

/**
 * Per-reply TTS factory (D-CM13). The agent's `ttsNode` asks for one TTS per reply so that
 * provider-specific per-reply settings (OpenAI `instructions`) can be applied.
 */
export interface TtsAdapter {
  /**
   * Return the TTS instance for one reply. Instances are cached by voice, instructions and speed.
   * @param reply The reply whose `tts` settings are applied.
   * @param voice The persona's voice profile.
   * @returns A LiveKit TTS ready for `session.tts` / `ttsNode`.
   */
  forReply(reply: { tts: PatientReply["tts"] }, voice: VoiceProfile): tts.TTS;
}

/** Builds a fresh LiveKit STT instance (one per session). */
export type SttFactory = () => stt.STT;
