/**
 * Encounter screen zones (inside the AppShell): the body panel (door note, body figure) and the
 * dominant interview panel (header, 16:9 patient frame, in voice mode the call bar, transcript,
 * composer). In voice mode the conversation is folded away by default so the call gets the room (MN, live demo);
 * one button shows it again. The composer (typed fallback) stays visible.
 */
import { useState, type ReactNode } from "react";

export interface EncounterLayoutProps {
  /** Body panel content: door note card, body figure, tutor facts. */
  side: ReactNode;
  /** Interview header row: title, status, End Session. */
  header: ReactNode;
  /** Content of the 16:9 patient frame: PatientView (face now, avatar video later). */
  patient: ReactNode;
  /** Voice mode only: the call bar under the patient frame; absent in text mode. */
  call?: ReactNode;
  /** The conversation; in voice mode the live subtitles. */
  transcript: ReactNode;
  composer: ReactNode;
}

/**
 * Arrange the encounter zones.
 * @param props See EncounterLayoutProps.
 * @returns The layout.
 */
export function EncounterLayout({ side, header, patient, call, transcript, composer }: EncounterLayoutProps) {
  const withCall = call !== undefined && call !== null;
  const [chatOpen, setChatOpen] = useState(false);
  const chatShown = !withCall || chatOpen;
  // Phones only (mobile.css): the side panel folds behind a "Patient info" button; desktop CSS hides the button and ignores data-info.
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="encounter">
      <button
        type="button"
        className="encounter__info-toggle"
        aria-expanded={infoOpen}
        aria-controls="encounter-side"
        onClick={() => setInfoOpen((o) => !o)}
      >
        {infoOpen ? "Hide patient info" : "Patient info"}
      </button>
      <aside
        className="panel encounter__side"
        id="encounter-side"
        aria-label="Patient information"
        data-info={infoOpen ? "open" : "closed"}
      >
        {side}
      </aside>
      <section
        className="panel encounter__interview"
        aria-label="Patient interview"
        data-call={withCall ? "true" : undefined}
        data-chat={withCall ? (chatOpen ? "open" : "closed") : undefined}
      >
        <header className="encounter__header">{header}</header>
        <div className="patient-frame">{patient}</div>
        {withCall && (
          <div className="encounter__call">
            {call}
            <button
              type="button"
              className="encounter__chat-toggle"
              aria-expanded={chatOpen}
              aria-controls="encounter-transcript"
              onClick={() => setChatOpen((o) => !o)}
            >
              {chatOpen ? "Hide conversation" : "Show conversation"}
            </button>
          </div>
        )}
        {/* Hidden, not removed: live subtitles keep arriving and are there when the student opens it. */}
        <div className="encounter__transcript" id="encounter-transcript" hidden={!chatShown}>
          {transcript}
        </div>
        <div className="encounter__composer">{composer}</div>
      </section>
    </div>
  );
}
