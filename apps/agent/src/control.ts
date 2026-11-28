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

/**
 * Handle one `vip.control` text: parse leniently, then apply to the Encounter.
 * @param text Raw message text.
 * @param encounter Target encounter.
 * @param opts `log` for ignored messages; `onEnd` runs after an `end_session` was applied (close the session).
 * @returns True if a known message was applied.
 */
export function handleControlText(
  text: string,
  encounter: Pick<Encounter, "control">,
  opts: { log?: (line: string) => void; onEnd?: () => void } = {},
): boolean {
  const msg = parseControlMessage(text, opts.log);
  if (!msg) return false;
  encounter.control(msg);
  if (msg.type === "end_session") opts.onEnd?.();
  return true;
}
