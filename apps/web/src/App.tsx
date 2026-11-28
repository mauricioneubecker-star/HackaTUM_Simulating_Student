/** Top-level screen switch. Picker part: loading → picker | error. */
import type { ApiClient } from "./api/client.js";
import { AppShell } from "./components/layout/AppShell.js";
import { ErrorView } from "./components/ErrorView.js";
import { Picker } from "./components/Picker.js";
import { effectiveDebug } from "./state/session.js";
import { useSessionController } from "./state/useSessionController.js";

/**
 * The app.
 * @param props.api API client.
 * @returns The current screen inside the shell.
 */
export function App({ api }: { api: ApiClient }) {
  const { state, setDebug, retry } = useSessionController(api);

  let content;
  if (state.phase === "picking") {
    content = (
      <Picker
        cases={state.cases}
        health={state.health}
        debug={effectiveDebug(state)}
        onDebugChange={setDebug}
        // No onStart until the interview screen exists (S1.4): Start stays disabled.
      />
    );
  } else if (state.phase === "error") {
    content = <ErrorView message={state.error?.message ?? "Unknown error"} onRetry={retry} />;
  } else {
    content = (
      <section className="panel panel--center" aria-busy="true">
        <p className="panel__lead">Loading cases …</p>
      </section>
    );
  }

  return (
    <AppShell active="cases" interviewEnabled={false}>
      {content}
    </AppShell>
  );
}
