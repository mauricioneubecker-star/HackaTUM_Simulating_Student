/** Small, testable room-side glue: state forwarding and `vip.control` handling (no LiveKit imports). */
import type { Encounter, EncounterEvent, VipStateEvent } from "@vip/shared";
import { parseControlMessage } from "./protocol.js";

/**
 * Build the Encounter listener that forwards ONLY `kind: "state"` events (never `turn_logged`, which carries
 * hidden data) to the room.
 * @param publish Sends one VipStateEvent to `vip.state`.
 * @returns Listener for `encounter.on`.
 */
export function forwardStateEvents(publish: (e: VipStateEvent) => void): (e: EncounterEvent) => void {
  return (e) => {
    if (e.kind === "state") publish(e.event);
  };
}

/** The part of LiveKit's `voice.AgentSession` that {@link stopSessionOnEnd} uses (1.11 `shutdown`). */
export interface ShutdownableSession {
  shutdown(options?: { drain?: boolean; reason?: string }): void;
}

/**
 * Build the Encounter listener that stops the voice session once the encounter has ended (review #3): on
 * `session_ended`, `session.shutdown()` (idempotent in LiveKit 1.11: a second call while closing is ignored).
 * An end trigger drains, so the exit line already queued finishes; user / timeout / error ends stop at once.
 * @param getSession Returns the running session, or undefined while it is still starting (main then checks
 *   `encounter.ended` after start).
 * @returns Listener for `encounter.on`.
 */
export function stopSessionOnEnd(getSession: () => ShutdownableSession | undefined): (e: EncounterEvent) => void {
  return (e) => {
    if (e.kind !== "state" || e.event.type !== "session_ended") return;
    const reason = e.event.reason;
    getSession()?.shutdown({ drain: reason === "end_trigger", reason: `vip_${reason}` });
  };
}

/**
 * Handle one `vip.control` text: parse leniently, then apply to the Encounter. An `order` after the session ended is
 * dropped with a log line (CONTRACTS §2 0.3.10); its result reaches `vip.state` as `diagnostic_result` through
 * {@link forwardStateEvents}.
 * @param text Raw message text.
 * @param encounter Target encounter (`ended` optional, for test doubles).
 * @param opts `log` for ignored messages; `onEnd` runs after an `end_session` was applied (close the session).
 * @returns True if a known message was applied.
 */
export function handleControlText(
  text: string,
  encounter: Pick<Encounter, "control"> & Partial<Pick<Encounter, "ended">>,
  opts: { log?: (line: string) => void; onEnd?: () => void } = {},
): boolean {
  const msg = parseControlMessage(text, opts.log);
  if (!msg) return false;
  if (msg.type === "order" && encounter.ended) {
    opts.log?.(`vip.control ignored: order "${msg.method}" after the session ended`);
    return false;
  }
  encounter.control(msg);
  if (msg.type === "end_session") opts.onEnd?.();
  return true;
}
