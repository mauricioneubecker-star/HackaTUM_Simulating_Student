/**
 * Tutor view only (#49 view 4): the trend chart of the five affect dimensions + rapport over the turns
 * (`TrendChart`), then per turn five bars (anxiety, irritation, sadness, pain, embarrassment) with their values and
 * the emotion label, newest turn first, from `turn_debug.affect`. Only rendered in the tutor view.
 */
import type { TurnDebugEvent } from "../state/session.js";
import { AFFECT_KEYS, affectBars } from "../debug/trail.js";
import { TrendChart } from "./TrendChart.js";

/**
 * Render the emotion section.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @returns The section, or null without events.
 */
export function AffectStrip({ events }: { events: readonly TurnDebugEvent[] }) {
  if (events.length === 0) return null;
  const turns = [...events].reverse();
  return (
    <section className="affect" aria-label="Emotion per turn">
      <h3 className="affect__title">Emotion and rapport over time</h3>
      <TrendChart events={events} />
      <h4 className="affect__sub">Per turn, newest first (bars 0 to 1)</h4>
      <p className="affect__legend">
        {AFFECT_KEYS.map(({ key, label }) => (
          <span key={key} className="affect__legend-item">
            <span className={`affect__swatch affect__swatch--${key}`} aria-hidden="true" />
            {label}
          </span>
        ))}
      </p>
      <ol className="affect__turns">
        {turns.map((event, i) => (
          <li key={i} className="affect__turn" data-testid="affect-turn">
            <span className="affect__turn-no">T{event.debug.turn}</span>
            <span className="affect__bars">
              {affectBars(event.affect).map((bar) => (
                <span key={bar.key} className="affect__col" title={`${bar.label} ${bar.value.toFixed(2)}`}>
                  <span className="affect__num">{bar.value >= 0.05 ? bar.value.toFixed(1) : ""}</span>
                  <span
                    className={`affect__bar affect__bar--${bar.key}`}
                    style={{ height: `${Math.max(3, bar.value * 100)}%` }}
                  />
                </span>
              ))}
            </span>
            <span className="affect__label">
              {event.affect?.label ?? "?"}
              {typeof event.affect?.intensity === "number" ? ` ${event.affect.intensity.toFixed(2)}` : ""}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
