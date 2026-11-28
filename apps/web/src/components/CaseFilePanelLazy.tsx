/**
 * Lazy wrapper for the tutor case file panel (T-CM38, #67): it lands in its own `CaseFilePanel-*.js` chunk, the only
 * file where the leak check tolerates the word for hidden clinical data. Student mode never renders it.
 */
import { lazy, Suspense } from "react";
import type { CaseDebug } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";

const Panel = lazy(() => import("./CaseFilePanel.js"));

/**
 * Render the case file panel once its chunk has loaded.
 * @param props.caseDebug The `case_debug` payload or null.
 * @param props.events `turn_debug` events, oldest first.
 * @returns The panel (tutor view only; the caller gates on tutor mode).
 */
export function CaseFilePanelLazy(props: { caseDebug: CaseDebug | null; events: TurnDebugEvent[] }) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
