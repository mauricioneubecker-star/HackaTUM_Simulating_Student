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
  | {
      kind: "turn";
      /** Text for the engine: unanswered messages that never reached it, then the last one, joined with a space. */
      text: string;
      /** Id of the last user message (becomes `handledId` once answered). */
      itemId: string;
      /** Ids of all user messages this turn carries, oldest first (the last one is `itemId`). */
      itemIds: string[];
      studentInterrupted: boolean;
      metrics?: UserTurnMetrics;
    }
  | { kind: "none" };

/**
 * Decide the engine call for one `llmNode` invocation. Spoken and typed (`lk.chat`) input both end up as the
 * last user message of the chat context, so one path serves both.
 *
 * Quick turns (re-review #3): if the student says U1 and then U2 before U1's engine call reached the engine (it was
 * aborted while queued), U1 is not lost. Every unanswered user message (after `handledId`) that never reached the
 * engine is sent together with the last one as one turn, joined with a space. The last user message is always sent,
 * also when an earlier call for it reached the engine but was aborted (it is asked again).
 * @param items `chatCtx.items`.
 * @param handledId Id of the last user message the engine already answered.
 * @param opened Whether `encounter.open()` was already called (or attempted).
 * @param reached Ids of user messages whose engine call reached the engine (default: none).
 * @returns `open` before the first call; `turn` for a new non-empty user message (`studentInterrupted` = the
 *   assistant message before it was cut off); otherwise `none`.
 */
export function pickEngineCall(
  items: readonly ChatItemLike[],
  handledId: string | undefined,
  opened: boolean,
  reached: ReadonlySet<string> = new Set(),
): EngineCall {
  if (!opened) return { kind: "open" };
  const isUser = (it: ChatItemLike | undefined): boolean => !!it && it.type === "message" && it.role === "user";
  const idx = items.findLastIndex(isUser);
  const user = items[idx];
  if (!user || user.id === handledId) return { kind: "none" };
  const text = (user.textContent ?? "").trim();
  if (!text) return { kind: "none" };
  const handledAt = handledId === undefined ? -1 : items.findIndex((it) => it.id === handledId);
  const earlier = items
    .slice(handledAt + 1, idx)
    .filter((it) => isUser(it) && !reached.has(it.id))
    .map((it) => ({ id: it.id, text: (it.textContent ?? "").trim() }))
    .filter((m) => m.text);
  let studentInterrupted = false;
  for (let i = idx - 1; i >= 0; i--) {
    const it = items[i];
    if (it && it.type === "message" && it.role === "assistant") {
      studentInterrupted = it.interrupted === true;
      break;
    }
  }
  return {
    kind: "turn",
    text: [...earlier.map((m) => m.text), text].join(" "),
    itemId: user.id,
    itemIds: [...earlier.map((m) => m.id), user.id],
    studentInterrupted,
    ...(user.metrics ? { metrics: user.metrics } : {}),
  };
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
 * e.g. interrupted before any audio) from the queue. Matching runs newest-first (re-review #3), so a stale entry
 * sharing a short prefix with the newest reply ("Well, ...") does not take its commit. Without a prefix match (or
 * with empty heard text) the **newest** waiting reply is taken (review #3): the item that arrives now belongs to the
 * latest reply far more often than to one that was superseded. Exception (#3): heard text that matches no waiting
 * reply but does match a reply already committed as unspoken belongs to that reply (a late item), so the fallback
 * is skipped instead of committing the newest reply with someone else's text.
 * @param queue Awaiting replies, oldest first (mutated).
 * @param heardText Text of the assistant item (possibly truncated by an interruption).
 * @param unspokenTexts Generated texts of replies already committed as unspoken (default none).
 * @returns The matching reply with the dropped ones; undefined if the queue is empty or the item belongs to an
 *   unspoken reply.
 */
export function takeAwaitingReply(
  queue: AwaitingReply[],
  heardText: string,
  unspokenTexts: readonly string[] = [],
): TakenReply | undefined {
  const heard = normaliseForMatch(heardText);
  let at = heard ? queue.findLastIndex((r) => normaliseForMatch(r.text).startsWith(heard)) : -1;
  const fallback = at < 0;
  if (fallback && heard && unspokenTexts.some((t) => normaliseForMatch(t).startsWith(heard))) return undefined;
  if (fallback) at = queue.length - 1;
  const reply = queue[at];
  if (!reply) return undefined;
  const dropped = queue.splice(0, at + 1).slice(0, -1);
  return { reply, dropped, fallback };
}
