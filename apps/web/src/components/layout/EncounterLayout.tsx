/**
 * Encounter screen zones (inside the AppShell): the body panel (door note, body figure) and the
 * dominant interview panel (header, 16:9 patient frame, in voice mode the call bar, transcript,
 * composer).
 */
import type { ReactNode } from "react";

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
  return (
    <div className="encounter">
      <aside className="panel encounter__side" aria-label="Patient information">
        {side}
      </aside>
      <section
        className="panel encounter__interview"
        aria-label="Patient interview"
        data-call={withCall ? "true" : undefined}
      >
        <header className="encounter__header">{header}</header>
        <div className="patient-frame">{patient}</div>
        {withCall && <div className="encounter__call">{call}</div>}
        <div className="encounter__transcript">{transcript}</div>
        <div className="encounter__composer">{composer}</div>
      </section>
    </div>
  );
}
