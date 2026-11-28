/**
 * The running text interview: body panel (door note, body figure fed by `patient_body`; tutor view adds
 * "Revealed so far" and the raw turn data) and the interview panel (header with End Session, the patient, the
 * conversation, the composer). The patient is drawn only by PatientView, fed only by
 * `patient_emotion`.
 */
import { useMemo } from "react";
import { canSend, revealedSoFar, type State } from "../state/session.js";
import { BodyView, markersFromPoints } from "./BodyView.js";
import { Composer } from "./Composer.js";
import { DebugPanel } from "./DebugPanel.js";
import { UntruthBadges } from "./UntruthBadges.js";
import { DoorNote } from "./DoorNote.js";
import { InterviewHeader } from "./InterviewHeader.js";
import { PatientView } from "./PatientView.js";
import { RevealedList } from "./RevealedList.js";
import { Transcript } from "./Transcript.js";
import { EncounterLayout } from "./layout/EncounterLayout.js";

export interface EncounterProps {
  /** Session state in phase connecting, active or ending (`state.session` set). */
  state: State;
  /** Send the student's message; false if it was not accepted. */
  onSend(text: string): boolean;
  onEnd(): void;
}

/**
 * Status line of the interview header.
 * @param state Session state.
 * @returns Short status text.
 */
function statusText(state: State): string {
  if (state.phase === "connecting") return "Connecting …";
  if (state.phase === "ending") return "Ending …";
  return "In progress · History-taking";
}

/**
 * Render the encounter screen.
 * @param props See EncounterProps.
 * @returns The screen, or null without a session.
 */
export function Encounter({ state, onSend, onEnd }: EncounterProps) {
  const session = state.session;
  const tutor = session?.debug === true;
  const revealed = useMemo(() => (tutor ? revealedSoFar(state.debugEvents) : []), [tutor, state.debugEvents]);
  const markers = useMemo(() => markersFromPoints(state.bodyPoints), [state.bodyPoints]);
  if (!session) return null;

  return (
    <EncounterLayout
      side={
        <>
          <h2 className="panel__title panel__title--small">Patient information</h2>
          <DoorNote doorNote={session.doorNote} setting={session.setting} />
          {/* Points come only from patient_body: felt wordings of facts the student has heard in full. */}
          <BodyView points={markers} />
          {tutor && (
            <div className="tutor-block">
              <RevealedList items={revealed} />
              <UntruthBadges events={state.debugEvents} />
              <DebugPanel events={state.debugEvents} />
            </div>
          )}
        </>
      }
      header={<InterviewHeader status={statusText(state)} onEnd={onEnd} endDisabled={state.phase === "ending"} />}
      patient={<PatientView emotion={state.emotion} speaking={state.activity === "streaming"} />}
      transcript={<Transcript lines={state.transcript} patientName={session.personaName} />}
      composer={
        <>
          {state.notice && (
            <p className="notice" role="status">
              {state.notice}
            </p>
          )}
          <Composer disabled={!canSend(state)} onSend={onSend} />
        </>
      }
    />
  );
}
