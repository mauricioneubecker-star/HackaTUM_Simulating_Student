/**
 * Tutor view only (S1.8): per turn a horizontal bar per measured hop (endpointing, STT, brain, guard,
 * actor first token, first sentence, TTS first audio) with its milliseconds and the turn's
 * `firstAudioMs`, plus running p50 / p95 per hop. Absent hops are omitted, never drawn as 0. The data
 * comes from `turn_debug.latency`, which only arrives in debug sessions, so student mode has nothing
 * to render here (the parent renders this component only in the tutor view).
 */
import type { TurnDebugEvent } from "../state/session.js";
import { useEffect } from "react";
import { useChartWidth } from "./useChartWidth.js";
import { HOPS, latencyRows, latencyStats } from "../debug/latency.js";
import { trailRows } from "../debug/trail.js";

/** Target for the first patient audio, ms (reference line in the chart). */
export const LATENCY_TARGET_MS = 1500;

const MIN_COL = 72;
const MAX_COL = 150;
const BAR = 9;
const PAD = { left: 40, right: 12, top: 14, bottom: 34 };
const H = 230;
const PLOT_H = H - PAD.top - PAD.bottom;

/**
 * Render the latency view.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @returns The latency section, or null without events.
 */
export function LatencyBars({ events }: { events: readonly TurnDebugEvent[] }) {
  const { ref: scroller, width: boxW } = useChartWidth();
  const count = events.length;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [count, boxW, scroller]);
  if (events.length === 0) return null;
  const COL = Math.min(MAX_COL, Math.max(MIN_COL, (boxW - PAD.right) / events.length));
  const rowsInfo = [...trailRows(events)].reverse();
  const perTurn = events.map((e) => ({ turn: e.debug.turn, first: e.latency.firstAudioMs, rows: latencyRows(e.latency) }));
  const maxMs = Math.max(2000, ...perTurn.flatMap((t) => [t.first ?? 0, ...t.rows.map((r) => r.ms)]));
  const top = Math.ceil(maxMs / 500) * 500;
  const W = PAD.left + PAD.right + Math.ceil(events.length * COL);
  const yOf = (ms: number): number => PAD.top + (1 - Math.min(ms, top) / top) * PLOT_H;
  const ticks = Array.from({ length: top / 500 + 1 }, (_, i) => i * 500).filter((_, i, a) => a.length <= 7 || i % 2 === 0);
  const withFirst = perTurn.filter((t) => t.first !== undefined);
  const chartLabel = `Latency per turn, ${withFirst.length} of ${events.length} turns with first audio${
    withFirst.length > 0 ? `; latest ${Math.round(withFirst.at(-1)!.first!)} ms, target ${LATENCY_TARGET_MS} ms` : ""
  }.`;
  const latencies = events.map((e) => e.latency);
  const stats = latencyStats(latencies);
  return (
    <section className="latency" aria-label="Latency per hop">
      <h3 className="latency__title">Latency per turn (ms)</h3>
      <ul className="latency__legend" aria-label="Legend">
        <li className="latency__legend-item"><span className="latency__swatch latency__swatch--total" aria-hidden="true" />First audio (total)</li>
        {HOPS.map((h) => (
          <li key={h.key} className="latency__legend-item">
            <span className={`latency__swatch latency__swatch--${h.key}`} aria-hidden="true" />
            {h.label}
          </li>
        ))}
        <li className="latency__legend-item"><span className="latency__swatch latency__swatch--target" aria-hidden="true" />Target {LATENCY_TARGET_MS} ms</li>
      </ul>
      <div className="latency__frame">
        <svg className="latency__axis-svg" width={PAD.left} height={H} viewBox={`0 0 ${PAD.left} ${H}`} aria-hidden="true">
          {ticks.map((t) => (
            <text key={t} className="latency__ytick" x={PAD.left - 6} y={yOf(t) + 4} textAnchor="end">{t}</text>
          ))}
        </svg>
        <div className="latency__scroll" ref={scroller}>
          <svg className="latency__svg" width={W - PAD.left} height={H} viewBox={`${PAD.left} 0 ${W - PAD.left} ${H}`} role="img" aria-label={chartLabel}>
            {ticks.map((t) => (
              <line key={t} className="latency__grid" x1={PAD.left} x2={W - PAD.right} y1={yOf(t)} y2={yOf(t)} />
            ))}
            <line className="latency__target" x1={PAD.left} x2={W - PAD.right} y1={yOf(LATENCY_TARGET_MS)} y2={yOf(LATENCY_TARGET_MS)} />
            {perTurn.map((t, i) => {
              const cx = PAD.left + COL / 2 + i * COL;
              const bars = [
                ...(t.first !== undefined ? [{ key: "total", label: "First audio", ms: t.first }] : []),
                ...t.rows,
              ];
              const w = bars.length * BAR;
              const row = rowsInfo[i]!;
              const over = t.first !== undefined && t.first > LATENCY_TARGET_MS;
              const tip = [
                `Turn ${t.turn}${t.first !== undefined ? `: ${Math.round(t.first)} ms to first audio${over ? " (over target)" : ""}` : ""}`,
                ...t.rows.map((r) => `${r.label}: ${Math.round(r.ms)} ms`),
                row.acts.length > 0 ? `Student act: ${row.acts.join(", ")}` : "",
                row.topics.length > 0 ? `Topic: ${row.topics.join(", ")}` : "",
              ].filter(Boolean).join("\n");
              return (
                <g key={i} data-testid="latency-col">
                  {bars.map((b, k) => (
                    <rect
                      key={b.key}
                      className={`latency__col-bar latency__col-bar--${b.key}${b.key === "total" && over ? " latency__col-bar--over" : ""}`}
                      x={cx - w / 2 + k * BAR}
                      y={yOf(b.ms)}
                      width={BAR - 1}
                      height={Math.max(1, PAD.top + PLOT_H - yOf(b.ms))}
                    />
                  ))}
                  {t.first !== undefined && (
                    <text className={`latency__col-value${over ? " latency__col-value--over" : ""}`} x={cx} y={yOf(Math.max(...bars.map((b) => b.ms))) - 4} textAnchor="middle">
                      {Math.round(t.first)}
                    </text>
                  )}
                  <text className="latency__col-turn" x={cx} y={H - 14} textAnchor="middle">T{t.turn}</text>
                  <rect x={cx - COL / 2} y={PAD.top} width={COL} height={H - PAD.top} fill="transparent">
                    <title>{tip}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <h4 className="latency__sub">Hops per turn</h4>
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
