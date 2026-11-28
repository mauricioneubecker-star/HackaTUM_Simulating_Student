/** Pure decision helper of `PatientAgent.llmNode`: which engine call does this LLM request need? */

/** Structural subset of LiveKit's `ChatItem` / `ChatMessage` that the decision needs. */
export interface ChatItemLike {
  id: string;
  type: string;
  role?: string;
  textContent?: string | undefined;
  interrupted?: boolean;
}

/** What `llmNode` should do. */
export type EngineCall =
  | { kind: "open" }
  | { kind: "turn"; text: string; itemId: string; studentInterrupted: boolean }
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
  return { kind: "turn", text, itemId: user.id, studentInterrupted };
}

/** A reply waiting for its assistant `conversation_item_added`. */
export interface AwaitingReply {
  replyId: string;
  /** Full text generated so far (accumulated while TTS consumes the stream). */
  text: string;
}

/**
 * Find which awaiting reply an assistant item belongs to and drop it (and older ones that never produced an item,
 * e.g. interrupted before any audio) from the queue.
 * @param queue Awaiting replies, oldest first (mutated).
 * @param heardText Text of the assistant item (possibly truncated by an interruption).
 * @returns The matching reply, or the oldest one if no text matches; undefined if the queue is empty.
 */
export function takeAwaitingReply(queue: AwaitingReply[], heardText: string): AwaitingReply | undefined {
  const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
  const heard = norm(heardText);
  let at = heard ? queue.findIndex((r) => norm(r.text).startsWith(heard)) : -1;
  if (at < 0) at = 0;
  const hit = queue[at];
  if (!hit) return undefined;
  queue.splice(0, at + 1);
  return hit;
}
