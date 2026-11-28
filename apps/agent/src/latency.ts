import type { EncounterCommitExtra } from "@vip/shared";

/** Latency marks the voice transport observes (subset of `LatencyMarkName`). */
type VoiceMarks = NonNullable<NonNullable<EncounterCommitExtra["latency"]>["marks"]>;

/**
 * Collects the voice-only latency marks of one turn. Pure and event-driven: callers pass epoch-ms
 * timestamps; nothing reads a clock. Marks keep the first observation per turn and are reported
 * in ms since t0 by `take()`, which also resets the tracker.
 *
 * One tracker per reply (review #3): `PatientAgent` creates it in `llmNode` and keeps it in a {@link ReplyLatencies}
 * map keyed by replyId, so marks of turn N+1 never land in turn N's `take()`. Sources:
 * - user `ChatMessage.metrics` (seconds) of the turn: `setT0(stoppedSpeakingAt * 1000)` (typed input: `Date.now()`),
 *   `onEou(endOfTurnDelay * 1000)`, `onFinalTranscript(t0 + transcriptionDelay * 1000)`
 * - agent `ttsNode` entry (first text to TTS): `onTtsRequest(Date.now())`
 * - first audio frame inside `ttsNode`: `onTtsFirstAudio(Date.now())`
 * - `metrics_collected` with `type: "tts_metrics"` (session TTS only): `onTtsMetrics(m.ttfbMs)` (fallback)
 * - `agent_state_changed` to speaking: `onAgentSpeaking(ev.createdAt)`
 */
export class LatencyTracker {
  private t0: number | undefined;
  private eouMs: number | undefined;
  private transcriptAt: number | undefined;
  private ttsRequestAt: number | undefined;
  private ttsTtfbMs: number | undefined;
  private ttsFirstAudioAt: number | undefined;
  private firstAudioAt: number | undefined;

  /** @returns t0 in epoch ms, if set. */
  get t0Value(): number | undefined {
    return this.t0;
  }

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
   * Record the first audio frame the TTS produced (measured in `ttsNode`); wins over `onTtsMetrics`.
   * @param at Epoch ms.
   * @returns Nothing.
   */
  onTtsFirstAudio(at: number): void {
    this.ttsFirstAudioAt ??= at;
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
      const direct = rel(this.ttsFirstAudioAt);
      if (direct !== undefined) marks.ttsFirstAudio = direct;
      else if (this.ttsTtfbMs !== undefined) marks.ttsFirstAudio = Math.round(req + this.ttsTtfbMs);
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
    this.t0 = this.eouMs = this.transcriptAt = this.ttsRequestAt = this.ttsTtfbMs = undefined;
    this.ttsFirstAudioAt = this.firstAudioAt = undefined;
  }
}

/** Per-reply latency trackers keyed by replyId (review #3: no cross-turn marks). */
export class ReplyLatencies {
  private readonly byReply = new Map<string, LatencyTracker>();

  /**
   * Attach a turn's tracker to its reply.
   * @param replyId Reply id from the Encounter.
   * @param tracker The tracker created for this turn.
   * @returns Nothing.
   */
  set(replyId: string, tracker: LatencyTracker): void {
    this.byReply.set(replyId, tracker);
  }

  /**
   * The tracker of a reply, if it is still open.
   * @param replyId Reply id.
   * @returns The tracker or undefined.
   */
  get(replyId: string | undefined): LatencyTracker | undefined {
    return replyId === undefined ? undefined : this.byReply.get(replyId);
  }

  /**
   * Take a reply's marks and forget the reply.
   * @param replyId Reply id.
   * @returns The marks (empty if the reply had no tracker).
   */
  take(replyId: string): NonNullable<EncounterCommitExtra["latency"]> {
    const t = this.byReply.get(replyId);
    this.byReply.delete(replyId);
    return t ? t.take() : { marks: {} };
  }

  /**
   * Forget a reply without reading its marks (reply dropped, never committed by us).
   * @param replyId Reply id.
   * @returns Nothing.
   */
  discard(replyId: string): void {
    this.byReply.delete(replyId);
  }

  /** @returns Number of open replies (tests, leak checks). */
  get size(): number {
    return this.byReply.size;
  }
}
