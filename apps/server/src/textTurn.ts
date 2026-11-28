/**
 * One text-mode turn as a stream of TextTurnEvents: the Encounter's client-safe state events, the reply's deltas,
 * `patient_done`, then the commit (which emits `turn_debug` in tutor mode and `session_ended` on an end trigger).
 */
import { EventEmitter, on } from "node:events";
import type { Encounter, EncounterReply, TextTurnEvent, TextTurnRequest } from "@vip/shared";

/** Message of the `error` event; details only go to the server log. */
export const TURN_ERROR_MESSAGE = "The patient could not answer.";

/** Options of runTextTurn. */
export interface TextTurnOptions {
  /** Aborts the reply (client gone, end while busy); the sent prefix is committed as interrupted. */
  signal: AbortSignal;
  /** Latency t0 of this turn, epoch ms (request start). */
  t0: number;
  /** Server log for failures. */
  log: (msg: string, err?: unknown) => void;
  /** Runs once open() has resolved (open turns only). */
  onOpened?: () => void;
}

/** A running turn. */
export interface TextTurn {
  /** Events in SSE message form (`{ data }`); ends after the commit. */
  events: AsyncIterable<{ data: TextTurnEvent }>;
  /** Resolves when the turn is over (committed or failed); never rejects. */
  done: Promise<void>;
}

/**
 * Adapt the argument arrays of `events.on` to SSE messages.
 * @param it Iterator of `[event]` argument arrays.
 * @returns SSE messages.
 */
async function* toSse(it: AsyncIterable<unknown[]>): AsyncIterable<{ data: TextTurnEvent }> {
  for await (const [e] of it) yield { data: e as TextTurnEvent };
}

/**
 * Run one text turn. Subscribes to the Encounter before open()/turn() (session_started is emitted synchronously
 * inside open()), forwards only `state` events, streams non-empty deltas, sends `patient_done` unless aborted and
 * commits the sent text (`interrupted` = aborted). On a failure it commits an uncommitted reply as interrupted
 * (so the next turn does not log `commit_missing`) and, unless the turn was aborted, logs it and emits one `error`
 * event.
 * @param encounter The session's Encounter.
 * @param req `{ kind: "open" }` or `{ kind: "student", text }` (validated).
 * @param opts Signal, t0, log and onOpened.
 * @returns The event stream and a promise for the end of the turn.
 */
export function runTextTurn(encounter: Encounter, req: TextTurnRequest, opts: TextTurnOptions): TextTurn {
  const { signal, t0, log, onOpened } = opts;
  const bus = new EventEmitter();
  // Listening starts here, so events emitted before the consumer pulls are buffered; "end" closes it after the buffer.
  const iterator = on(bus, "e", { close: ["end"] });
  /**
   * Queue one event for the stream.
   * @param e The event.
   * @returns Whether a listener took it (always true while the iterator is open).
   */
  const emit = (e: TextTurnEvent): boolean => bus.emit("e", e);

  const done = (async (): Promise<void> => {
    const off = encounter.on((e) => {
      if (e.kind === "state") emit({ type: "state", event: e.event });
    });
    let reply: EncounterReply | undefined;
    let commitStarted = false;
    let sent = "";
    try {
      if (req.kind === "open") {
        reply = await encounter.open({ signal, t0 });
        onOpened?.();
      } else {
        reply = await encounter.turn(req.text, { signal, t0 });
      }
      for await (const delta of reply.text) {
        if (signal.aborted) break;
        if (!delta) continue;
        sent += delta;
        emit({ type: "patient_delta", text: delta });
      }
      if (!signal.aborted) emit({ type: "patient_done", turn: reply.turn, text: sent, emotion: reply.emotion.label });
      commitStarted = true;
      await encounter.commit(reply.replyId, { heardText: sent, interrupted: signal.aborted });
    } catch (err) {
      // An aborted turn (client gone, session ended) may reject on purpose: no error log, no `error` after the end.
      if (!signal.aborted) log("text turn failed", err);
      if (reply && !commitStarted) {
        try {
          await encounter.commit(reply.replyId, { heardText: sent, interrupted: true });
        } catch (commitErr) {
          log("commit after a failed turn failed", commitErr);
        }
      }
      if (!signal.aborted) emit({ type: "error", message: TURN_ERROR_MESSAGE });
    } finally {
      off();
      bus.emit("end");
    }
  })();

  return { events: toSse(iterator), done };
}
