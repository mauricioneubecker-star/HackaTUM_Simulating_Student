/**
 * Top-level screen switch: loading → picker → encounter → end screen, and the error view. The
 * voice call's audio renderer lives here, outside the screens, for as long as the controller holds
 * a transport, so no screen switch cuts the patient's audio.
 */
import { lazy, Suspense, useEffect } from "react";
import type { ApiClient } from "./api/client.js";
import { AppShell, type View } from "./components/layout/AppShell.js";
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
  const inInterview = session !== null && (phase === "connecting" || phase === "active" || phase === "ending");

  /**
   * Sidebar navigation: "Cases" leaves the end screen or a session error; a running interview is
   * left only through End Session.
   * @param view Chosen entry.
   * @returns Nothing.
   */
  function navigate(view: View): void {
    if (view === "cases" && (phase === "ended" || (phase === "error" && session))) newSession();
  }

  let content;
  if (phase === "picking") {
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
      <AppShell active={inInterview ? "interview" : "cases"} interviewEnabled={inInterview} onNavigate={navigate}>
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
