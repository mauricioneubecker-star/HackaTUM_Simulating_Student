/** FIFO of final student transcripts from the Realtime input transcription, awaited by `onUserTurnCompleted`. */

/** One final transcript. */
export interface FinalTranscript {
  /** The text (may be empty: noise, silence). */
  text: string;
  /** Epoch ms when it arrived. */
  at: number;
}

/**
 * Why the transcript arrives separately: with `turnDetection: null` our VAD ends the turn, LiveKit commits the audio
 * buffer and calls `onUserTurnCompleted` at once; the Realtime API transcribes the committed audio afterwards and
 * reports it as `input_audio_transcription_completed` (session event `user_input_transcribed`, `isFinal`). Every
 * committed turn produces one final event (empty text included), so the FIFO stays aligned with the turns.
 */
export class TranscriptInbox {
  private readonly queue: FinalTranscript[] = [];
  private waiter: ((t: FinalTranscript | undefined) => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Add a final transcript (hands it to a waiting `next` call first).
   * @param t The transcript.
   * @returns Nothing.
   */
  push(t: FinalTranscript): void {
    const w = this.waiter;
    if (w) {
      this.waiter = undefined;
      clearTimeout(this.timer);
      w(t);
      return;
    }
    this.queue.push(t);
  }

  /**
   * Take the oldest unconsumed transcript, or wait for the next one.
   * @param timeoutMs Give up after this many ms.
   * @returns The transcript, or undefined on timeout (or when another `next` call took over).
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
