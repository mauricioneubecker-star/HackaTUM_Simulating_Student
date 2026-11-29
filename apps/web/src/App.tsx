/**
 * Top-level screen switch: loading → picker → encounter → end screen, and the error view. The
 * voice call's audio renderer lives here, outside the screens, for as long as the controller holds
 * a transport, so no screen switch cuts the patient's audio.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import type { ApiClient } from "./api/client.js";
import { AppShell, type View } from "./components/layout/AppShell.js";
import { CaseLab } from "./components/CaseLab.js";
import { Encounter } from "./components/Encounter.js";
import { EndScreen } from "./components/EndScreen.js";
import { ErrorView } from "./components/ErrorView.js";
import { Picker } from "./components/Picker.js";
import { voiceOffer } from "./state/mode.js";
import { effectiveDebug } from "./state/session.js";
import { useSessionController, type SessionControllerOptions } from "./state/useSessionController.js";
import { preloadLiveKit } from "./voice/lazyTransport.js";

/** LiveKit's audio renderer, loaded with the rest of the LiveKit code only for voice. */
const RoomAudioRenderer = lazy(() =>
  import("@livekit/components-react").then((m) => ({ default: m.RoomAudioRenderer })),
);

export interface AppProps {
  api: ApiClient;
  /** Voice transport factory and timeouts (tests and the dev replay); default LiveKit. */
  voice?: SessionControllerOptions;
}

/**
 * The app.
 * @param props See AppProps.
 * @returns The current screen inside the shell.
 */
export function App({ api, voice }: AppProps) {
  const controller = useSessionController(api, voice);
  const { state, start, send, order, end, newSession, setDebug, setSessionDebug, setMode, setPipeline, toggleMic, switchToText, retry } =
    controller;
  const { phase, session } = state;
  const offer = voiceOffer(state.health);

  // Voice is offered: fetch the LiveKit code now, so the Start click can unlock audio at once.
  useEffect(() => {
    if (offer === "available" && !voice?.createVoiceTransport) void preloadLiveKit();
  }, [offer, voice?.createVoiceTransport]);
  // Case lab (#142, D-MN5): tutor-only, and only when the server runs with CASE_FACTORY=1.
  const [view, setView] = useState<"cases" | "lab">("cases");
  const labVisible = api.caseLab !== undefined && state.health?.caseFactory === true && effectiveDebug(state);
  // D-CM91 (#208): the picker's person widgets replace the Case lab page; its nav entry stays only as a fallback (?lab=1).
  const labPageFallback = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("lab") === "1";
  const inInterview = session !== null && (phase === "connecting" || phase === "active" || phase === "ending");

  /**
   * Sidebar navigation: "Cases" leaves the end screen or a session error; a running interview is
   * left only through End Session.
   * @param target Chosen entry.
   * @returns Nothing.
   */
  function navigate(target: View): void {
    if (target === "lab") {
      if (labVisible && (phase === "picking" || phase === "ended" || (phase === "error" && session))) {
        if (phase !== "picking") newSession();
        setView("lab");
      }
      return;
    }
    setView("cases");
    if (target === "cases" && (phase === "ended" || (phase === "error" && session))) newSession();
  }

  let content;
  if (phase === "picking" && view === "lab" && labVisible && api.caseLab) {
    content = (
      <CaseLab
        lab={api.caseLab}
        voiceAvailable={offer === "available"}
        onPlay={(caseId, personaId, summary, asStudent, options) => {
          setView("cases");
          start(caseId, personaId, options?.mode ?? "text", summary, asStudent ? false : undefined, options?.script);
        }}
      />
    );
  } else if (phase === "picking") {
    content = (
      <Picker
        cases={state.cases}
        health={state.health}
        debug={effectiveDebug(state)}
        onDebugChange={setDebug}
        mode={state.mode}
        onModeChange={setMode}
        voiceOffer={offer}
        pipeline={state.pipelinePref}
        onPipelineChange={setPipeline}
        onStart={start}
        lab={labVisible ? api.caseLab : undefined}
        onLabPlay={(caseId, personaId, summary, asStudent, options) =>
          start(caseId, personaId, options?.mode ?? state.mode, summary, asStudent ? false : undefined, options?.script)
        }
      />
    );
  } else if (inInterview) {
    content = (
      <Encounter
        state={state}
        onSend={send}
        onOrder={order}
        onEnd={end}
        onDebugChange={setSessionDebug}
        onToggleMic={toggleMic}
        onUseText={switchToText}
        room={controller.voiceRoom}
        avatarVideo={controller.avatarVideo}
      />
    );
  } else if (phase === "ended" && session) {
    content = <EndScreen lines={state.transcript} patientName={session.personaName} onNew={newSession} debugEvents={state.debugEvents} api={api} sessionId={session.sessionId} />;
  } else if (phase === "error") {
    content = (
      <ErrorView
        message={state.error?.message ?? "Unknown error"}
        onRetry={retry}
        {...(session ? { onBack: newSession } : {})}
        {...(session && state.error?.offerTextMode ? { onTextMode: switchToText } : {})}
      />
    );
  } else {
    content = (
      <section className="panel panel--center" aria-busy="true">
        <p className="panel__lead">Loading cases …</p>
      </section>
    );
  }

  return (
    <>
      <AppShell
        active={inInterview ? "interview" : phase === "picking" && view === "lab" && labVisible ? "lab" : "cases"}
        interviewEnabled={inInterview}
        labEnabled={labVisible && labPageFallback}
        onNavigate={navigate}
      >
        {content}
      </AppShell>
      {controller.voiceRoom && (
        <Suspense fallback={null}>
          <RoomAudioRenderer room={controller.voiceRoom} />
        </Suspense>
      )}
    </>
  );
}
