/** Pure decision helper of `PatientAgent.llmNode`: which engine call does this LLM request need? */

/** Structural subset of LiveKit's `ChatItem` / `ChatMessage` that the decision needs. */
export interface ChatItemLike {
  id: string;
  type: string;
  role?: string;
  textContent?: string | undefined;
  interrupted?: boolean;
  /** LiveKit `ChatMessage.metrics` (`llm.MetricsReport`, times in seconds); set on spoken user turns only. */
  metrics?: UserTurnMetrics;
}

/** The fields of LiveKit's `MetricsReport` the agent reads (all in seconds; `stoppedSpeakingAt` is epoch seconds). */
export interface UserTurnMetrics {
  stoppedSpeakingAt?: number;
  endOfTurnDelay?: number;
  transcriptionDelay?: number;
}

/** What `llmNode` should do. */
export type EngineCall =
  | { kind: "open" }
  | { kind: "turn"; text: string; itemId: string; studentInterrupted: boolean; metrics?: UserTurnMetrics }
  | { kind: "none" };

/**
 * Decide the engine call for one `llmNode` invocation. Spoken and typed (`lk.chat`) input both end up as the
 * last user message of the chat context, so one path serves both.
 * @param items `chatCtx.items`.
 * @param handledId Id of the last user message already sent to the engine.
 * @param opened Whether `encounter.open()` was already called.
 * @returns `open` before the first call; `turn` for a new non-empty user message (`studentInterrupted` = the
 *   assistant message before it was cut off); otherwise `none`.
 */
export function pickEngineCall(items: readonly ChatItemLike[], handledId: string | undefined, opened: boolean): EngineCall {
  if (!opened) return { kind: "open" };
  let idx = -1;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it && it.type === "message" && it.role === "user") {
      idx = i;
      break;
    }
  }
  const user = items[idx];
  if (!user || user.id === handledId) return { kind: "none" };
  const text = (user.textContent ?? "").trim();
  if (!text) return { kind: "none" };
  let studentInterrupted = false;
  for (let i = idx - 1; i >= 0; i--) {
    const it = items[i];
    if (it && it.type === "message" && it.role === "assistant") {
      studentInterrupted = it.interrupted === true;
      break;
    }
  }
  return { kind: "turn", text, itemId: user.id, studentInterrupted, ...(user.metrics ? { metrics: user.metrics } : {}) };
}

/** A reply waiting for its assistant `conversation_item_added`. */
export interface AwaitingReply {
  replyId: string;
  /** Full text generated so far (accumulated while TTS consumes the stream). */
  text: string;
}

/** Result of {@link takeAwaitingReply}. */
export interface TakenReply {
  /** The reply the assistant item belongs to. */
  reply: AwaitingReply;
  /** Older replies removed from the queue (never produced an item, e.g. interrupted before any audio). */
  dropped: AwaitingReply[];
  /** True if no reply matched the heard text and the newest waiting reply was taken instead. */
  fallback: boolean;
}

/**
 * Normalise text for matching heard text against generated text: lowercase, letters and digits only (drops
 * punctuation and whitespace runs, so LiveKit's markdown / emoji transforms and spacing do not break the match).
 * @param s Text.
 * @returns The normalised text.
 */
export function normaliseForMatch(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Find which awaiting reply an assistant item belongs to and drop it (and older ones that never produced an item,
 * e.g. interrupted before any audio) from the queue. Without a prefix match (or with empty heard text) the
 * **newest** waiting reply is taken (review #3): the item that arrives now belongs to the latest reply far more
 * often than to one that was superseded.
 * @param queue Awaiting replies, oldest first (mutated).
 * @param heardText Text of the assistant item (possibly truncated by an interruption).
 * @returns The matching reply with the dropped ones; undefined if the queue is empty.
 */
export function takeAwaitingReply(queue: AwaitingReply[], heardText: string): TakenReply | undefined {
  const heard = normaliseForMatch(heardText);
  let at = heard ? queue.findIndex((r) => normaliseForMatch(r.text).startsWith(heard)) : -1;
  const fallback = at < 0;
  if (fallback) at = queue.length - 1;
  const reply = queue[at];
  if (!reply) return undefined;
  const dropped = queue.splice(0, at + 1).slice(0, -1);
  return { reply, dropped, fallback };
}
