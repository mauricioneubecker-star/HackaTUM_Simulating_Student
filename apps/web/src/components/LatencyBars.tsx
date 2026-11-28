/**
 * Tutor view only (S1.8): per turn a horizontal bar per measured hop (endpointing, STT, brain, guard,
 * actor first token, first sentence, TTS first audio) with its milliseconds and the turn's
 * `firstAudioMs`, plus running p50 / p95 per hop. Absent hops are omitted, never drawn as 0. The data
 * comes from `turn_debug.latency`, which only arrives in debug sessions, so student mode has nothing
 * to render here (the parent renders this component only in the tutor view).
 */
import type { TurnDebugEvent } from "../state/session.js";
import { latencyRows, latencyStats } from "../debug/latency.js";

/**
 * Render the latency view.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @returns The latency section, or null without events.
 */
export function LatencyBars({ events }: { events: readonly TurnDebugEvent[] }) {
  if (events.length === 0) return null;
  const latencies = events.map((e) => e.latency);
  const stats = latencyStats(latencies);
  return (
    <section className="latency" aria-label="Latency per hop">
      <h3 className="latency__title">Latency per hop</h3>
      <ol className="latency__turns">
        {events.map((event, index) => {
          const rows = latencyRows(event.latency);
          const first = event.latency.firstAudioMs;
          const max = Math.max(1, first ?? 0, ...rows.map((r) => r.ms));
          return (
            <li key={index} className="latency__turn" data-testid="latency-turn">
              <p className="latency__turn-title">
                Turn {event.debug.turn}
                {first !== undefined && <span className="latency__first"> · first audio {Math.round(first)} ms</span>}
              </p>
              {rows.length === 0 ? (
                <p className="latency__empty">No hop timings.</p>
              ) : (
                <ul className="latency__rows">
                  {rows.map((row) => (
                    <li key={row.key} className="latency__row" data-hop={row.key}>
                      <span className="latency__label">{row.label}</span>
                      <span className="latency__track" aria-hidden="true">
                        <span className="latency__bar" style={{ width: `${Math.max(2, (row.ms / max) * 100)}%` }} />
                      </span>
                      <span className="latency__ms">{Math.round(row.ms)} ms</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <table className="latency__stats">
        <caption className="latency__caption">Running p50 / p95 (ms)</caption>
        <thead>
          <tr>
            <th scope="col">Hop</th>
            <th scope="col">n</th>
            <th scope="col">p50</th>
            <th scope="col">p95</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => (
            <tr key={s.key} data-hop={s.key}>
              <th scope="row">{s.label}</th>
              <td>{s.n}</td>
              <td>{Math.round(s.p50)}</td>
              <td>{Math.round(s.p95)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
