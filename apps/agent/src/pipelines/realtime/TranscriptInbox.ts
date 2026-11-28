/** Final student transcripts from the Realtime input transcription, awaited by `onUserTurnCompleted`. */

/** One final transcript. */
export interface FinalTranscript {
  /** The text (may be empty: noise, silence). */
  text: string;
  /** Epoch ms when it arrived. */
  at: number;
  /** Id of the realtime conversation item the transcript belongs to (`user_input_transcribed.itemId`), if known. */
  itemId?: string | null;
}

/** Max remembered late item ids (a bound only; ids are unique, so they need no expiry). */
const MAX_LATE_IDS = 64;

/**
 * Why the transcript arrives separately: with `turnDetection: null` our VAD ends the turn, LiveKit commits the audio
 * buffer and calls `onUserTurnCompleted` at once; the Realtime API transcribes the committed audio afterwards and
 * reports it as `input_audio_transcription_completed` (session event `user_input_transcribed`, `isFinal`).
 *
 * Alignment rule: the transcript of the turn being answered can only arrive AFTER the hook started, so anything queued
 * at hook start belongs to an older turn and is dropped ({@link drainQueued}).
 *
 * Late transcripts (round-2 review #1): every `user_input_transcribed` event carries the realtime item id
 * (agent_activity.js:1493-1500). Item ids that sent partial (non-final) events but no final yet are "pending"
 * ({@link notePartial}); a turn whose wait timed out calls {@link markLate}, which marks exactly those ids as late, and
 * their finals are dropped BY ID. A timed-out turn with no pending id (transcription failed before any delta, or the
 * audio was too short to commit: realtime_model.js:693-699, :1477-1491) adds no mark, so it cannot swallow the next
 * turn's transcript. A final without an item id is never dropped.
 */
export class TranscriptInbox {
  private readonly queue: FinalTranscript[] = [];
  private readonly pendingIds = new Set<string>();
  private readonly lateIds = new Set<string>();
  private waiter: ((t: FinalTranscript | undefined) => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Note a partial (non-final) transcript event: its item is now known to be in transcription.
   * @param itemId Realtime item id of the partial event.
   * @returns Nothing.
   */
  notePartial(itemId: string): void {
    if (!this.lateIds.has(itemId)) this.pendingIds.add(itemId);
  }

  /**
   * Add a final transcript: dropped if its item id was marked late, else handed to a waiting `next` call or queued.
   * @param t The transcript.
   * @returns False if it was dropped as the late transcript of an earlier, timed-out turn.
   */
  push(t: FinalTranscript): boolean {
    if (t.itemId) {
      this.pendingIds.delete(t.itemId);
      if (this.lateIds.delete(t.itemId)) return false;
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
   * Record that a turn gave up waiting: the items in transcription right now (partials seen, no final yet) belong to it,
   * so their finals are dropped when they arrive. Adds nothing if no item is pending.
   * @returns The item ids marked late.
   */
  markLate(): string[] {
    const ids = [...this.pendingIds];
    this.pendingIds.clear();
    for (const id of ids) this.lateIds.add(id);
    while (this.lateIds.size > MAX_LATE_IDS) {
      const oldest = this.lateIds.values().next().value;
      if (oldest === undefined) break;
      this.lateIds.delete(oldest);
    }
    return ids;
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
