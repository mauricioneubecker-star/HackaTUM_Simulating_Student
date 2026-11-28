/**
 * Tutor view only: per-hop latency bars (S1.8) and the raw JSON of each `turn_debug` event, collapsible
 * (brief §5 "Debug toggle on").
 * Never rendered in student mode; there the reducer drops `turn_debug` anyway.
 */
import type { TurnDebugEvent } from "../state/session.js";
import { LatencyBars } from "./LatencyBars.js";

/**
 * Render the raw turn data.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @returns The collapsible panel.
 */
export function DebugPanel({ events }: { events: TurnDebugEvent[] }) {
  return (
    <details className="debug-panel">
      <summary className="debug-panel__summary">Raw turn data ({events.length})</summary>
      <LatencyBars events={events} />
      {events.length === 0 ? (
        <p className="debug-panel__empty">No turn data yet.</p>
      ) : (
        <ol className="debug-panel__list">
          {events.map((event, index) => (
            <li key={index} className="debug-panel__item">
              <p className="debug-panel__turn">Turn {event.debug.turn}</p>
              <pre className="debug-panel__json">{JSON.stringify(event, null, 2)}</pre>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
