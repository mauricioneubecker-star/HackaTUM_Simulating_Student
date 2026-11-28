/** End screen: the full transcript and "New session". */
import type { TranscriptLine, TurnDebugEvent } from "../state/session.js";
import { Icon } from "./Icon.js";
import { Transcript } from "./Transcript.js";
import { UntruthBadges } from "./UntruthBadges.js";

export interface EndScreenProps {
  lines: TranscriptLine[];
  patientName: string;
  onNew(): void;
  /** Tutor mode only: the session's `turn_debug` events (empty in student mode). */
  debugEvents?: readonly TurnDebugEvent[];
}

/**
 * Render the end screen.
 * @param props See EndScreenProps.
 * @returns The panel.
 */
export function EndScreen({ lines, patientName, onNew, debugEvents = [] }: EndScreenProps) {
  return (
    <section className="panel end-screen" aria-labelledby="end-title">
      <header className="end-screen__head">
        <div>
          <h1 id="end-title" className="panel__title">
            Session ended
          </h1>
          <p className="panel__lead">Your interview with {patientName}.</p>
        </div>
        <button type="button" className="btn btn--primary btn--large" onClick={onNew}>
          <Icon name="restart" />
          New session
        </button>
      </header>
      <UntruthBadges events={debugEvents} />
      <div className="end-screen__transcript">
        <Transcript lines={lines} patientName={patientName} />
      </div>
    </section>
  );
}
