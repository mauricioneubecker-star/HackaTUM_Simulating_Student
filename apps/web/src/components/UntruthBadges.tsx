/**
 * Tutor view only (#33): "Scripted untruth … stated at turn N / caught at turn M". Renders nothing without
 * untruths, and in student mode the reducer holds no `turn_debug` events, so nothing is ever shown there.
 */
import type { TurnDebugEvent } from "../state/session.js";
import { scriptedUntruths, untruthText } from "../state/untruths.js";

/**
 * Render the untruth badges.
 * @param props.events The session's `turn_debug` events.
 * @returns The badge list, or null.
 */
export function UntruthBadges({ events }: { events: readonly TurnDebugEvent[] }) {
  const lines = scriptedUntruths(events);
  if (lines.length === 0) return null;
  return (
    <ul className="untruth-badges" aria-label="Scripted untruths">
      {lines.map((line) => (
        <li key={line.id} className={`untruth-badge${line.caughtAt !== undefined ? " untruth-badge--caught" : ""}`}>
          {untruthText(line)}
        </li>
      ))}
    </ul>
  );
}
