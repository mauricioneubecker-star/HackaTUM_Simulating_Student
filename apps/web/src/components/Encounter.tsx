/**
 * The running interview: body panel (door note, body figure fed by `patient_body`, the diagnostic orders; tutor view adds "Revealed
 * so far", the #49 rapport / emotion strips and turn trail, the case file and the raw turn data) and the interview panel (header with End Session, the patient, in voice
 * the call bar, the conversation or live subtitles, the composer). The patient is drawn only by
 * PatientView, fed only by `patient_emotion` and whether the patient is talking.
 */
import { useMemo, useState } from "react";
import type { Room } from "livekit-client";
import type { DiagnosticMethod, ImagingRegion } from "@vip/shared";
import type { AvatarVideo } from "../voice/transport.js";
import { canSend, isDebugAllowed, isPatientSpeaking, revealedSoFar, type State } from "../state/session.js";
import { BodyView, markersFromPoints } from "./BodyView.js";
import { CallBar } from "./CallBar.js";
import { Composer } from "./Composer.js";
import { ScriptedStudentControl } from "./ScriptedStudentControl.js";
import { CaseFilePanelLazy } from "./CaseFilePanelLazy.js";
import { AffectStrip } from "./AffectStrip.js";
import { DebugPanel } from "./DebugPanel.js";
import { GuardsPanel } from "./GuardsPanel.js";
import { RapportStrip } from "./RapportStrip.js";
import { TutorCharts } from "./TutorCharts.js";
import { UntruthBadges } from "./UntruthBadges.js";
import { DoorNote } from "./DoorNote.js";
import { InterviewHeader } from "./InterviewHeader.js";
import { OrdersPanel } from "./OrdersPanel.js";
import { useTestTransition } from "./TestTransition.js";
import { pipelineLabel } from "./labels.js";
import { PatientView } from "./PatientView.js";
import { RevealedList } from "./RevealedList.js";
import { Transcript } from "./Transcript.js";
import { EncounterLayout } from "./layout/EncounterLayout.js";
import { CallLook } from "./call/CallLook.js";
import { resolveLook } from "../state/prefs.js";

export interface EncounterProps {
  /** Session state in phase connecting, active or ending (`state.session` set). */
  state: State;
  /** Send the student's message; false if it was not accepted. */
  onSend(text: string): boolean;
  /** Order a diagnostic (OD-10); `region` for X-ray / MRI (#133); false if it was not sent. */
  onOrder(method: DiagnosticMethod, region?: ImagingRegion): boolean;
  onEnd(): void;
  /** Tutor view switch in the header (#129); without it (or without server debug) no switch is shown. */
  onDebugChange?: (on: boolean) => void;
  /** Voice: mute or unmute the microphone. */
  onToggleMic?: () => void;
  /** Voice: leave the call for a text interview. */
  onUseText?: () => void;
  /** Voice: the call's LiveKit room (audio unlock button). */
  room?: Room | undefined;
  /** Voice: the live avatar's video (#93); the SVG face without it. */
  avatarVideo?: AvatarVideo | undefined;
}

/**
 * Status line of the interview header.
 * @param state Session state.
 * @returns Short status text.
 */
function statusText(state: State): string {
  // Voice: until the patient agent is in the room and ready.
  if (state.phase === "connecting" || state.activity === "joining") return "Connecting …";
  if (state.phase === "ending") return "Ending …";
  if (state.voice?.connection === "reconnecting") return "Reconnecting …";
  return "In progress · History-taking";
}

/**
 * Do nothing (a voice action without a handler).
 * @returns Nothing.
 */
function noop(): void {}

/**
 * Render the encounter screen.
 * @param props See EncounterProps.
 * @returns The screen, or null without a session.
 */
export function Encounter({ state, onSend, onOrder, onEnd, onDebugChange, onToggleMic, onUseText, room, avatarVideo }: EncounterProps) {
  const session = state.session;
  const voice = session?.mode === "voice" ? state.voice : null;
  const tutor = session?.debug === true;
  const revealed = useMemo(() => (tutor ? revealedSoFar(state.debugEvents) : []), [tutor, state.debugEvents]);
  const markers = useMemo(() => markersFromPoints(state.bodyPoints), [state.bodyPoints]);
  // Experimental full-screen call look (?look=call, remembered); voice only, text keeps the layout.
  const [look] = useState(() => resolveLook(typeof window === "undefined" ? "" : window.location.search));
  // Black screen around a test; the student sees the new result only once the screen is black.
  const { shownResults, overlay } = useTestTransition(state.results, state.ordered);
  if (!session) return null;

  const side = (
        <>
          <h2 className="panel__title panel__title--small">Patient information</h2>
          <DoorNote doorNote={session.doorNote} setting={session.setting} />
          {/* Points come only from patient_body: felt wordings of facts the student has heard in full. */}
          <BodyView points={markers} />
          {/* Student-visible: only results the student ordered (the reducer drops any other). */}
          <OrdersPanel results={shownResults} onOrder={onOrder} disabled={state.phase !== "active"} />
          {tutor && (
            <div className="tutor-block">
              {/* Labels A/B runs (brief §5); only the tutor view knows which pipeline was asked for. */}
              {session.debugFromTurn !== undefined && session.debugFromTurn > 0 && (
                <p className="tutor-pipeline">Tutor data from about turn {session.debugFromTurn + 1} on.</p>
              )}
              {voice && <p className="tutor-pipeline">Voice pipeline: {pipelineLabel(session.pipeline)}</p>}
              <RevealedList items={revealed} />
              <UntruthBadges events={state.debugEvents} />
              {/* #49: rapport vs gates + ICE meter, emotion strip, turn trail (guards); all from turn_debug / case_debug. */}
              <TutorCharts events={state.debugEvents} caseDebug={state.caseDebug} />
              <RapportStrip events={state.debugEvents} caseDebug={state.caseDebug} />
              <AffectStrip events={state.debugEvents} />
              <GuardsPanel events={state.debugEvents} />
              <CaseFilePanelLazy caseDebug={state.caseDebug} events={state.debugEvents} />
              <DebugPanel events={state.debugEvents} />
            </div>
          )}
        </>
  );
  const composer = (
        <>
          {state.notice && (
            <p className="notice" role="status">
              {state.notice}
            </p>
          )}
          {/* #205: scripted student of a Case lab start, tutor view only (text: send the next line; voice: teleprompter). */}
          {tutor && session.script && (
            <ScriptedStudentControl
              key={session.script.caseId}
              script={session.script}
              mode={voice ? "voice" : "text"}
              disabled={!canSend(state)}
              onSend={onSend}
            />
          )}
          {/* Voice: typed input goes on lk.chat (S1.8) and is allowed while the patient talks (it interrupts). */}
          <Composer
            disabled={!canSend(state)}
            onSend={onSend}
            variant={voice ? "fallback" : "primary"}
          />
        </>
  );
  // The black-screen transition when a test result arrives (portal to the body, so it covers both looks).
  const patient = (
    <>
      <PatientView
        emotion={state.emotion}
        speaking={isPatientSpeaking(state)}
        avatarVideo={voice ? avatarVideo : undefined}
        personaId={session.personaId}
        personaName={session.personaName}
      />
      {overlay}
    </>
  );

  if (voice && look === "call") {
    return (
      <CallLook
        patientName={session.personaName}
        status={statusText(state)}
        active={state.phase === "active"}
        activity={state.activity}
        mic={voice.mic}
        room={room}
        lines={state.transcript}
        patient={patient}
        side={side}
        composer={composer}
        onToggleMic={onToggleMic ?? noop}
        onUseText={onUseText ?? noop}
        onEnd={onEnd}
        disabled={state.phase === "ending"}
      />
    );
  }

  return (
    <EncounterLayout
      side={side}
      header={
        <InterviewHeader
          status={statusText(state)}
          onEnd={onEnd}
          endDisabled={state.phase === "ending"}
          debug={tutor}
          {...(onDebugChange && isDebugAllowed(state.health) && state.phase === "active" ? { onDebugChange } : {})}
        />
      }
      patient={patient}
      {...(voice
        ? {
            call: (
              <CallBar
                activity={state.activity}
                mic={voice.mic}
                room={room}
                onToggleMic={onToggleMic ?? noop}
                onUseText={onUseText ?? noop}
                disabled={state.phase === "ending"}
              />
            ),
          }
        : {})}
      transcript={<Transcript lines={state.transcript} patientName={session.personaName} thinking={state.phase === "active" && state.activity === "thinking"} />}
      composer={composer}
    />
  );
}
