/**
 * Tutor view only (#49 "Guards", views 1 + 3): the turn trail, newest turn on top and open by default. Per turn the
 * plan source and brain time against the brain timeout, the student's acts / topics, releases with their source
 * (brain, rule floor, rules), blocked releases with the rule, story-layer flags with their evidence, deflections
 * with the reason, what was heard vs cut off, and notable Director / guard events. All labels come from the
 * `turn_debug` data (debug/trail.ts); this file names no case data. The reducer drops `turn_debug` in student mode,
 * and the parent renders this only in the tutor view.
 */
import type { ReactNode } from "react";
import { DEFAULT_BRAIN_TIMEOUT_MS } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";
import { trailRows, type TrailRow } from "../debug/trail.js";

/** Chip label of each plan source. */
const SOURCE_LABEL: Record<NonNullable<TrailRow["source"]>, string> = {
  llm: "brain",
  rules: "rules",
  fallback: "fallback",
};

/**
 * One labelled line of chips; renders nothing when there are no chips.
 * @param props.label Line label.
 * @param props.children The chips.
 * @param props.show Whether the line has content.
 * @returns The line, or null.
 */
function Line({ label, show, children }: { label: string; show: boolean; children: ReactNode }) {
  if (!show) return null;
  return (
    <p className="trail__line">
      <span className="trail__label">{label}</span>
      {children}
    </p>
  );
}

/**
 * Brain time against the timeout as a small bar.
 * @param props.ms Brain wall time.
 * @param props.timeoutMs Brain timeout.
 * @returns The meter.
 */
function BrainMeter({ ms, timeoutMs }: { ms: number; timeoutMs: number }) {
  const over = ms >= timeoutMs;
  return (
    <span className={`trail__brain${over ? " trail__brain--over" : ""}`} title="Brain time / brain timeout">
      <span className="trail__brain-track" aria-hidden="true">
        <span className="trail__brain-bar" style={{ width: `${Math.min(100, Math.max(2, (ms / timeoutMs) * 100))}%` }} />
      </span>
      {Math.round(ms)} / {timeoutMs} ms
    </span>
  );
}

/**
 * One turn of the trail.
 * @param props.row The trail row.
 * @param props.timeoutMs Brain timeout for the meter.
 * @returns The list item.
 */
function TurnItem({ row, timeoutMs }: { row: TrailRow; timeoutMs: number }) {
  const said = [...row.acts, ...row.topics];
  return (
    <li className="trail__turn" data-testid="trail-turn">
      <p className="trail__head">
        <span className="trail__turn-no">Turn {row.turn}</span>
        {row.source && (
          <span className={`trail__chip trail__chip--src-${row.source}`} data-testid="trail-source">
            {SOURCE_LABEL[row.source]}
          </span>
        )}
        {row.brainMs !== undefined && <BrainMeter ms={row.brainMs} timeoutMs={timeoutMs} />}
      </p>
      <Line label="Asked" show={said.length > 0}>
        {row.acts.map((a) => (
          <span key={`a-${a}`} className="trail__chip">
            {a}
          </span>
        ))}
        {row.topics.map((t) => (
          <span key={`t-${t}`} className="trail__chip trail__chip--topic">
            {t}
          </span>
        ))}
      </Line>
      <Line label="Released" show={row.releases.length > 0}>
        {row.releases.map((r, i) => (
          <span key={`${r.id}-${i}`} className="trail__chip trail__chip--release" data-source={r.source}>
            {r.id}
            {r.stage ? ` → ${r.stage}` : r.iceType ? ` (${r.iceType})` : ""}
            <span className={`trail__src trail__src--${r.source}`}>{r.source.replace("_", " ")}</span>
          </span>
        ))}
      </Line>
      <Line label="Blocked" show={row.blocked.length > 0}>
        {row.blocked.map((b, i) => (
          <span key={`${b.factId}-${i}`} className="trail__chip trail__chip--blocked">
            {b.factId} · {b.rule}
          </span>
        ))}
      </Line>
      <Line label="Flagged" show={row.flags.length > 0}>
        {row.flags.map((f, i) => (
          <span key={`${f.kind}-${i}`} className="trail__chip trail__chip--flag">
            {f.kind} “{f.evidence}”
          </span>
        ))}
      </Line>
      <Line label="Deflected" show={row.deflections.length > 0}>
        {row.deflections.map((d, i) => (
          <span key={`${d.topic}-${i}`} className="trail__chip trail__chip--deflect">
            {d.topic} · {d.reason}
          </span>
        ))}
      </Line>
      <Line label="Heard" show={row.heard.length > 0 || row.unheard.length > 0 || row.commitEvents.length > 0}>
        {row.heard.map((h, i) => (
          <span key={`h-${h.id}-${i}`} className="trail__chip trail__chip--heard">
            {h.id}
            {h.stage ? ` ${h.stage}` : ""}
          </span>
        ))}
        {row.unheard.map((id, i) => (
          <span key={`u-${id}-${i}`} className="trail__chip trail__chip--unheard">
            {id} not heard
          </span>
        ))}
        {row.commitEvents.map((e, i) => (
          <span key={`c-${e}-${i}`} className="trail__chip trail__chip--event">
            {e}
          </span>
        ))}
      </Line>
      <Line label="Events" show={row.events.length > 0}>
        {row.events.map((e) => (
          <span key={e.text} className={`trail__chip trail__chip--${e.tone}`}>
            {e.text}
          </span>
        ))}
      </Line>
    </li>
  );
}

/**
 * Render the turn trail (#49).
 * @param props.events The session's `turn_debug` events, oldest first.
 * @param props.brainTimeoutMs Brain timeout for the meter (default DEFAULT_BRAIN_TIMEOUT_MS; not on the wire).
 * @returns The trail section, or null without events.
 */
export function GuardsPanel({
  events,
  brainTimeoutMs = DEFAULT_BRAIN_TIMEOUT_MS,
}: {
  events: readonly TurnDebugEvent[];
  brainTimeoutMs?: number;
}) {
  if (events.length === 0) return null;
  const rows = trailRows(events);
  return (
    <section className="trail" aria-label="Turn trail">
      <h3 className="trail__title">Turn trail (newest first)</h3>
      <ol className="trail__turns">
        {rows.map((row, i) => (
          <TurnItem key={`${row.turn}-${i}`} row={row} timeoutMs={brainTimeoutMs} />
        ))}
      </ol>
    </section>
  );
}
