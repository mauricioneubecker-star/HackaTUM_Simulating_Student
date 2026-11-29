/**
 * Tutor view only: the five affect dimensions plus rapport as lines over the turns (x = turn number, y = 0..1), the
 * emotion label under every turn, a dashed 0.3 threshold (above it a label shows), the newest turn highlighted with
 * its values, and a marker where a dimension jumped. The tooltip of a turn column names the student's acts and the
 * topics from `turn_debug.debug`. Inline SVG, no dependency; a visually hidden table carries the same numbers.
 */
import { useEffect } from "react";
import { useChartWidth } from "./useChartWidth.js";
import type { TurnDebugEvent } from "../state/session.js";
import { AFFECT_KEYS, affectBars, rapportSeries, trailRows } from "../debug/trail.js";

/** Value above which the patient's emotion label is shown (the 0.3 threshold). */
export const LABEL_THRESHOLD = 0.3;
/** A change of at least this much between two turns gets a jump marker. */
export const JUMP_DELTA = 0.15;

const MIN_COL = 64;
const MAX_COL = 140;
const PAD = { left: 34, right: 16, top: 22, bottom: 52 };
const H = 300;
const PLOT_H = H - PAD.top - PAD.bottom;

/** One jump: a dimension that moved at least {@link JUMP_DELTA} since the previous turn. */
export interface Jump {
  turn: number;
  label: string;
  delta: number;
}

/**
 * @param events The session's `turn_debug` events, oldest first.
 * @returns The jumps of the affect dimensions and rapport.
 */
export function findJumps(events: readonly TurnDebugEvent[]): Jump[] {
  const out: Jump[] = [];
  const rapport = new Map(rapportSeries(events).map((p) => [p.turn, p.rapport]));
  for (let i = 1; i < events.length; i++) {
    const prev = affectBars(events[i - 1]!.affect);
    const cur = affectBars(events[i]!.affect);
    const turn = events[i]!.debug.turn;
    cur.forEach((bar, k) => {
      const delta = bar.value - prev[k]!.value;
      if (Math.abs(delta) >= JUMP_DELTA) out.push({ turn, label: bar.label, delta });
    });
    const r0 = rapport.get(events[i - 1]!.debug.turn);
    const r1 = rapport.get(turn);
    if (r0 !== undefined && r1 !== undefined && Math.abs(r1 - r0) >= JUMP_DELTA) out.push({ turn, label: "Rapport", delta: r1 - r0 });
  }
  return out;
}

const sign = (d: number): string => `${d >= 0 ? "+" : "-"}${Math.abs(d).toFixed(2)}`;

/**
 * Render the trend chart.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @returns The chart block, or null without events.
 */
export function TrendChart({ events }: { events: readonly TurnDebugEvent[] }) {
  const { ref: scroller, width: boxW } = useChartWidth();
  const n = events.length;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [n, boxW, scroller]);
  if (n === 0) return null;
  const COL = Math.min(MAX_COL, Math.max(MIN_COL, n > 0 ? (boxW - PAD.right) / n : MIN_COL));
  const rows = [...trailRows(events)].reverse();
  const jumps = findJumps(events);
  const rapport = new Map(rapportSeries(events).map((p) => [p.turn, p.rapport]));
  const W = PAD.left + PAD.right + Math.ceil(n * COL);
  const xOf = (i: number): number => PAD.left + COL / 2 + i * COL;
  const yOf = (v: number): number => PAD.top + (1 - Math.min(1, Math.max(0, v))) * PLOT_H;
  const series = [
    ...AFFECT_KEYS.map(({ key, label }, k) => ({
      key: key as string,
      label,
      values: events.map((e) => affectBars(e.affect)[k]!.value as number | undefined),
    })),
    { key: "rapport", label: "Rapport", values: events.map((e) => rapport.get(e.debug.turn)) },
  ];
  const last = n - 1;
  const summary = `Emotion and rapport over ${n} turns. Latest: ${series.map((s) => `${s.label} ${(s.values[last] ?? 0).toFixed(2)}`).join(", ")}.`;
  return (
    <div className="trend">
      <ul className="trend__legend" aria-label="Legend with latest values">
        {series.map((s) => (
          <li key={s.key} className="trend__legend-item">
            <span className={`trend__swatch trend__swatch--${s.key}`} aria-hidden="true" />
            {s.label} <strong>{s.values[last] === undefined ? "–" : s.values[last]!.toFixed(2)}</strong>
          </li>
        ))}
      </ul>
      <div className="trend__frame">
        <svg className="trend__axis-svg" width={PAD.left} height={H} viewBox={`0 0 ${PAD.left} ${H}`} aria-hidden="true">
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <text key={v} className="trend__ytick" x={PAD.left - 6} y={yOf(v) + 4} textAnchor="end">
              {v}
            </text>
          ))}
        </svg>
        <div className="trend__scroll" ref={scroller}>
          <svg className="trend__svg" width={W - PAD.left} height={H} viewBox={`${PAD.left} 0 ${W - PAD.left} ${H}`} role="img" aria-label={summary}>
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <line key={v} className="trend__grid" x1={PAD.left} x2={W - PAD.right} y1={yOf(v)} y2={yOf(v)} />
            ))}
            <line className="trend__threshold" x1={PAD.left} x2={W - PAD.right} y1={yOf(LABEL_THRESHOLD)} y2={yOf(LABEL_THRESHOLD)} />
            <text className="trend__threshold-label" x={PAD.left + 4} y={yOf(LABEL_THRESHOLD) - 4}>
              emotion label shown above {LABEL_THRESHOLD}
            </text>
            <rect className="trend__now" x={xOf(last) - COL / 2} y={PAD.top - 8} width={COL} height={PLOT_H + 16} rx={6} />
            {series.map((s) => {
              const pts = s.values.flatMap((v, i) => (v === undefined ? [] : [[xOf(i), yOf(v), v, i] as const]));
              const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
              const end = pts.at(-1);
              return (
                <g key={s.key} className={`trend__series trend__series--${s.key}`}>
                  {pts.length > 1 && <path className="trend__line" d={d} />}
                  {pts.map(([x, y, v, i]) => (
                    <circle key={i} className="trend__dot" cx={x} cy={y} r={i === last ? 5 : 3}>
                      <title>{`${s.label}, turn ${events[i]!.debug.turn}: ${v.toFixed(2)}`}</title>
                    </circle>
                  ))}
                  {end && (
                    <text className="trend__value" x={end[0] + 9} y={end[1] + 3}>
                      {end[2].toFixed(2)}
                    </text>
                  )}
                </g>
              );
            })}
            {events.map((e, i) => {
              const row = rows[i]!;
              const above = (e.affect?.intensity ?? 0) >= LABEL_THRESHOLD;
              const turnJumps = jumps.filter((j) => j.turn === e.debug.turn);
              const tip = [
                `Turn ${e.debug.turn}: ${e.affect?.label ?? "?"}${typeof e.affect?.intensity === "number" ? ` (intensity ${e.affect.intensity.toFixed(2)})` : ""}`,
                row.acts.length > 0 ? `Student act: ${row.acts.join(", ")}` : "",
                row.topics.length > 0 ? `Topic: ${row.topics.join(", ")}` : "",
                ...turnJumps.map((j) => `Jump: ${j.label} ${sign(j.delta)}`),
              ].filter(Boolean).join("\n");
              return (
                <g key={i} data-testid="trend-turn">
                  <rect className="trend__hit" x={xOf(i) - COL / 2} y={PAD.top - 8} width={COL} height={H - PAD.top} fill="transparent">
                    <title>{tip}</title>
                  </rect>
                  {turnJumps.length > 0 && (
                    <text className="trend__jump" x={xOf(i)} y={PAD.top - 11} textAnchor="middle" data-testid="trend-jump">
                      ▲
                    </text>
                  )}
                  <text className={`trend__turn-no${i === last ? " trend__turn-no--now" : ""}`} x={xOf(i)} y={H - 34} textAnchor="middle">
                    T{e.debug.turn}
                  </text>
                  <text className={`trend__emotion${above ? " trend__emotion--on" : ""}`} x={xOf(i)} y={H - 20} textAnchor="middle">
                    {above ? (e.affect?.label ?? "?") : "·"}
                  </text>
                  {row.topics[0] && (
                    <text className="trend__topic" x={xOf(i)} y={H - 7} textAnchor="middle">
                      {row.topics[0].length > 10 ? `${row.topics[0].slice(0, 9)}…` : row.topics[0]}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <div className="visually-hidden">
      <table>
        <caption>Emotion and rapport per turn</caption>
        <thead>
          <tr>
            <th scope="col">Turn</th>
            <th scope="col">Emotion</th>
            {series.map((s) => (
              <th key={s.key} scope="col">{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((e, i) => (
            <tr key={i}>
              <th scope="row">{e.debug.turn}</th>
              <td>{e.affect?.label ?? "?"}</td>
              {series.map((s) => (
                <td key={s.key}>{s.values[i] === undefined ? "" : s.values[i]!.toFixed(2)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
