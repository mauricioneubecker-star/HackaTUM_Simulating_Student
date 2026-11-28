/** Final student transcripts from the Realtime input transcription, awaited by `onUserTurnCompleted`. */

/** One final transcript. */
export interface FinalTranscript {
  /** The text (may be empty: noise, silence). */
  text: string;
  /** Epoch ms when it arrived. */
  at: number;
}

/** How long a transcript that missed its turn's timeout may still arrive and be dropped, ms. */
export const LATE_TRANSCRIPT_WINDOW_MS = 20_000;

/**
 * Why the transcript arrives separately: with `turnDetection: null` our VAD ends the turn, LiveKit commits the audio
 * buffer and calls `onUserTurnCompleted` at once; the Realtime API transcribes the committed audio afterwards and
 * reports it as `input_audio_transcription_completed` (session event `user_input_transcribed`, `isFinal`).
 *
 * Alignment rule (no item id is available: `commitAudio` returns nothing and the `input_audio_buffer.committed` event
 * is not forwarded by the plugin, llm/openai_realtime/realtime_model.js:693-701): the transcript of the turn being
 * answered can only arrive AFTER the hook started, so anything queued at hook start belongs to an older turn and is
 * dropped ({@link drainQueued}). A turn whose wait timed out calls {@link markLate}: its transcript, if it arrives
 * later, is dropped instead of being taken as the next turn's (transcripts arrive in commit order). Marks expire after
 * {@link LATE_TRANSCRIPT_WINDOW_MS} so a transcription that never comes cannot swallow a later turn forever.
 */
export class TranscriptInbox {
  private readonly queue: FinalTranscript[] = [];
  private lateMarks: number[] = [];
  private waiter: ((t: FinalTranscript | undefined) => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Add a final transcript: dropped if a timed-out turn still expects it, else handed to a waiting `next` call or queued.
   * @param t The transcript.
   * @returns False if it was dropped as a late transcript of an earlier turn.
   */
  push(t: FinalTranscript): boolean {
    this.lateMarks = this.lateMarks.filter((m) => t.at - m <= LATE_TRANSCRIPT_WINDOW_MS);
    if (this.lateMarks.length > 0) {
      this.lateMarks.shift();
      return false;
    }
    const w = this.waiter;
    if (w) {
      this.waiter = undefined;
      clearTimeout(this.timer);
      w(t);
      return true;
    }
    this.queue.push(t);
    return true;
  }

  /**
   * Record that a turn gave up waiting: the next arriving transcript belongs to it.
   * @param at Epoch ms of the timeout.
   * @returns Nothing.
   */
  markLate(at: number): void {
    this.lateMarks.push(at);
  }

  /**
   * Remove and return everything queued (transcripts nobody consumed, i.e. of older turns).
   * @returns The removed transcripts, oldest first.
   */
  drainQueued(): FinalTranscript[] {
    return this.queue.splice(0);
  }

  /**
   * Wait for the next transcript (a queued one is taken first).
   * @param timeoutMs Give up after this many ms.
   * @returns The transcript, or undefined on timeout (or when a newer `next` call took over).
   */
  next(timeoutMs: number): Promise<FinalTranscript | undefined> {
    const hit = this.queue.shift();
    if (hit) return Promise.resolve(hit);
    this.waiter?.(undefined); // a newer waiter replaces an older one (the older turn was superseded)
    clearTimeout(this.timer);
    return new Promise((resolve) => {
      this.waiter = resolve;
      this.timer = setTimeout(() => {
        if (this.waiter === resolve) this.waiter = undefined;
        resolve(undefined);
      }, timeoutMs);
    });
  }

  /** @returns Number of transcripts nobody consumed yet (tests, leak checks). */
  get size(): number {
    return this.queue.length;
  }
}
