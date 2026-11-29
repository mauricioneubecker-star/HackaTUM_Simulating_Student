/**
 * Tutor view only (#49 views 2 + 5): rapport per turn as a small inline SVG line, with a dashed horizontal line at
 * every `rapport>=x` gate of the case (fact triggers, untruth resolve triggers, ICE unlocks), labelled with its value
 * and listed below with what it opens; a gate the latest rapport has reached is drawn solid. The header carries the
 * ICE meter (idea / concern / expectation heard, x of 3). Labels come from `case_debug` / `turn_debug` data
 * (debug/trail.ts); this file names no case data. Only rendered in the tutor view.
 */
import type { CaseDebug } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";
import { gateThresholds, iceMeter, rapportSeries } from "../debug/trail.js";

const W = 560;
const H = 190;
const PAD = { left: 34, right: 14, top: 14, bottom: 22 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

/**
 * @param r Rapport in 0..1.
 * @returns SVG y of that rapport.
 */
function yOf(r: number): number {
  return PAD.top + (1 - Math.min(1, Math.max(0, r))) * PLOT_H;
}

/**
 * @param i Point index.
 * @param n Number of points.
 * @returns SVG x of that point.
 */
function xOf(i: number, n: number): number {
  return n <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i * PLOT_W) / (n - 1);
}

/**
 * Render the rapport strip with gate lines and the ICE meter.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @param props.caseDebug The `case_debug` payload, or null (no gate lines then).
 * @returns The section, or null without events.
 */
export function RapportStrip({ events, caseDebug }: { events: readonly TurnDebugEvent[]; caseDebug: CaseDebug | null }) {
  if (events.length === 0) return null;
  const points = rapportSeries(events);
  const gates = gateThresholds(caseDebug);
  const ice = iceMeter(events, caseDebug);
  const current = points.at(-1)?.rapport;
  const n = points.length;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i, n).toFixed(1)},${yOf(p.rapport).toFixed(1)}`).join(" ");
  return (
    <section className="rapport" aria-label="Rapport and gates">
      <div className="rapport__head">
        <h3 className="rapport__title">
          Rapport{current !== undefined && <span className="rapport__now"> {current.toFixed(2)}</span>}
        </h3>
        <p className="rapport__ice" data-testid="ice-meter" title="Ideas, concerns, expectations heard">
          ICE {ice.heard}/{ice.total}
          {ice.items.map((item) => (
            <span key={item.type} className={`rapport__ice-pill${item.heard ? " rapport__ice-pill--heard" : ""}`}>
              {item.type}
            </span>
          ))}
        </p>
      </div>
      <svg className="rapport__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rapport per turn">
        <line className="rapport__axis" x1={PAD.left} x2={W - PAD.right} y1={yOf(0)} y2={yOf(0)} />
        <line className="rapport__axis" x1={PAD.left} x2={W - PAD.right} y1={yOf(1)} y2={yOf(1)} />
        {[0, 1].map((v) => (
          <text key={`y${v}`} className="rapport__gate-label" x={PAD.left - 4} y={yOf(v) + 4} textAnchor="end">
            {v}
          </text>
        ))}
        {gates.map((g) => (
          <g key={g.value} data-testid="rapport-gate">
            <line
              className={`rapport__gate${current !== undefined && current >= g.value ? " rapport__gate--open" : ""}`}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={yOf(g.value)}
              y2={yOf(g.value)}
            />
            <text className="rapport__gate-label" x={PAD.left - 4} y={yOf(g.value) + 4} textAnchor="end">
              {g.value}
            </text>
          </g>
        ))}
        {n > 1 && <path className="rapport__line" d={path} />}
        {points.map((p, i) => (
          <circle key={i} className="rapport__dot" cx={xOf(i, n)} cy={yOf(p.rapport)} r={4}>
            <title>{`Turn ${p.turn}: ${p.rapport.toFixed(2)}`}</title>
          </circle>
        ))}
        {n <= 14 && points.map((p, i) => (
          <text key={`v${i}`} className="rapport__val" x={xOf(i, n)} y={yOf(p.rapport) - 7} textAnchor="middle">
            {p.rapport.toFixed(2)}
          </text>
        ))}
        {points.map((p, i) => (
          <text key={`t${i}`} className="rapport__tick" x={xOf(i, n)} y={H - 4} textAnchor="middle">
            {p.turn}
          </text>
        ))}
      </svg>
      {gates.length > 0 && (
        <ul className="rapport__gates">
          {[...gates].reverse().map((g) => (
            <li key={g.value} className="rapport__gate-item">
              <span className="rapport__gate-value">≥ {g.value}</span> {g.labels.join(", ")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
