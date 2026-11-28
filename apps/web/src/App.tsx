/** Top-level screen switch: loading → picker → encounter → end screen, and the error view. */
import type { ApiClient } from "./api/client.js";
import { AppShell, type View } from "./components/layout/AppShell.js";
import { Encounter } from "./components/Encounter.js";
import { EndScreen } from "./components/EndScreen.js";
import { ErrorView } from "./components/ErrorView.js";
import { Picker } from "./components/Picker.js";
import { voiceOffer } from "./state/mode.js";
import { effectiveDebug } from "./state/session.js";
import { useSessionController } from "./state/useSessionController.js";

/**
 * The app.
 * @param props.api API client.
 * @returns The current screen inside the shell.
 */
export function App({ api }: { api: ApiClient }) {
  const { state, start, send, end, newSession, setDebug, setMode, retry } = useSessionController(api);
  const { phase, session } = state;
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
        voiceOffer={voiceOffer(state.health)}
        onStart={start}
      />
    );
  } else if (inInterview) {
    content = <Encounter state={state} onSend={send} onEnd={end} />;
  } else if (phase === "ended" && session) {
    content = <EndScreen lines={state.transcript} patientName={session.personaName} onNew={newSession} debugEvents={state.debugEvents} />;
  } else if (phase === "error") {
    content = (
      <ErrorView
        message={state.error?.message ?? "Unknown error"}
        onRetry={retry}
        {...(session ? { onBack: newSession } : {})}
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
    <AppShell active={inInterview ? "interview" : "cases"} interviewEnabled={inInterview} onNavigate={navigate}>
      {content}
    </AppShell>
  );
}
