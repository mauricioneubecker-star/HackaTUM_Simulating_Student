import type { EncounterCommitExtra } from "@vip/shared";

/** Latency marks the voice transport observes (subset of `LatencyMarkName`). */
type VoiceMarks = NonNullable<NonNullable<EncounterCommitExtra["latency"]>["marks"]>;

/**
 * Collects the voice-only latency marks of one turn. Pure and event-driven: callers pass epoch-ms
 * timestamps; nothing reads a clock. Marks keep the first observation per turn and are reported
 * in ms since t0 by `take()`, which also resets the tracker.
 *
 * LiveKit event to method:
 * - `user_state_changed` speaking to listening: `setT0(ev.createdAt)`
 * - `metrics_collected` with `type: "eou_metrics"`: `onEou(m.endOfUtteranceDelayMs)`
 * - `user_input_transcribed` with `isFinal`: `onFinalTranscript(ev.createdAt)`
 * - agent `ttsNode` entry (first text to TTS): `onTtsRequest(Date.now())`
 * - `metrics_collected` with `type: "tts_metrics"`: `onTtsMetrics(m.ttfbMs)`
 * - `agent_state_changed` to speaking: `onAgentSpeaking(ev.createdAt)`
 */
export class LatencyTracker {
  private t0: number | undefined;
  private eouMs: number | undefined;
  private transcriptAt: number | undefined;
  private ttsRequestAt: number | undefined;
  private ttsTtfbMs: number | undefined;
  private firstAudioAt: number | undefined;

  /**
   * Set t0: the user stopped speaking. Does not clear marks (a final transcript may precede it).
   * @param at Epoch ms.
   * @returns Nothing.
   */
  setT0(at: number): void {
    this.t0 = at;
  }

  /**
   * Record the end-of-utterance delay (`EOUMetrics.endOfUtteranceDelayMs`), already relative to t0.
   * @param endOfUtteranceDelayMs Delay in ms.
   * @returns Nothing.
   */
  onEou(endOfUtteranceDelayMs: number): void {
    this.eouMs ??= endOfUtteranceDelayMs;
  }

  /**
   * Record the final transcript time.
   * @param at Epoch ms.
   * @returns Nothing.
   */
  onFinalTranscript(at: number): void {
    this.transcriptAt ??= at;
  }

  /**
   * Record when the first text was handed to TTS.
   * @param at Epoch ms.
   * @returns Nothing.
   */
  onTtsRequest(at: number): void {
    this.ttsRequestAt ??= at;
  }

  /**
   * Record TTS time-to-first-byte (`TTSMetrics.ttfbMs`); only reported together with a TTS request time.
   * @param ttfbMs Milliseconds from request to first audio frame.
   * @returns Nothing.
   */
  onTtsMetrics(ttfbMs: number): void {
    this.ttsTtfbMs ??= ttfbMs;
  }

  /**
   * Record the agent starting to speak (first audio).
   * @param at Epoch ms.
   * @returns Nothing.
   */
  onAgentSpeaking(at: number): void {
    this.firstAudioAt ??= at;
  }

  /**
   * Return the observed marks in ms since t0 (rounded, clamped at 0) and reset for the next turn.
   * Without t0 only `eou` can be reported (it is already relative).
   * @returns `{ marks }` with only the observed marks.
   */
  take(): NonNullable<EncounterCommitExtra["latency"]> {
    const marks: VoiceMarks = {};
    const rel = (at: number | undefined): number | undefined =>
      at === undefined || this.t0 === undefined ? undefined : Math.max(0, Math.round(at - this.t0));
    if (this.eouMs !== undefined) marks.eou = Math.max(0, Math.round(this.eouMs));
    const tf = rel(this.transcriptAt);
    if (tf !== undefined) marks.transcriptFinal = tf;
    const req = rel(this.ttsRequestAt);
    if (req !== undefined) {
      marks.ttsRequest = req;
      if (this.ttsTtfbMs !== undefined) marks.ttsFirstAudio = Math.round(req + this.ttsTtfbMs);
    }
    const fa = rel(this.firstAudioAt);
    if (fa !== undefined) marks.firstAudio = fa;
    this.reset();
    return { marks };
  }

  /**
   * Clear all state.
   * @returns Nothing.
   */
  private reset(): void {
    this.t0 = this.eouMs = this.transcriptAt = this.ttsRequestAt = this.ttsTtfbMs = this.firstAudioAt = undefined;
  }
}
