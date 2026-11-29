/**
 * Tutor view only: a button that opens the debug charts (rapport, emotion over time, latency) in a large overlay,
 * because the side panel is narrow. Rendered by the tutor block only, so student mode never has it.
 */
import { useEffect, useState } from "react";
import type { CaseDebug } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";
import { AffectStrip } from "./AffectStrip.js";
import { LatencyBars } from "./LatencyBars.js";
import { RapportStrip } from "./RapportStrip.js";

/**
 * Render the "Enlarge charts" button and, when open, the overlay.
 * @param props.events The session's `turn_debug` events, oldest first.
 * @param props.caseDebug The `case_debug` payload, or null.
 * @returns The button (null without events) and the overlay.
 */
export function TutorCharts({ events, caseDebug }: { events: readonly TurnDebugEvent[]; caseDebug: CaseDebug | null }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (events.length === 0) return null;
  return (
    <>
      <button type="button" className="charts-open" onClick={() => setOpen(true)}>
        Enlarge charts ({events.length} turns)
      </button>
      {open && (
        <div className="charts-overlay" role="dialog" aria-modal="true" aria-label="Debug charts">
          <div className="charts-overlay__bar">
            <h2 className="charts-overlay__title">Debug charts</h2>
            <button type="button" className="charts-overlay__close" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <div className="charts-overlay__body">
            <RapportStrip events={events} caseDebug={caseDebug} />
            <AffectStrip events={events} />
            <LatencyBars events={events} />
          </div>
        </div>
      )}
    </>
  );
}
