/**
 * The only place with side effects around the session reducer. Picker part: load cases + health
 * once on mount (and on Retry), remember the debug toggle.
 */
import { useCallback, useEffect, useReducer, useState } from "react";
import type { ApiClient } from "../api/client.js";
import { loadDebugPref, saveDebugPref } from "./prefs.js";
import { createInitialState, sessionReducer, type State } from "./session.js";

export interface SessionController {
  state: State;
  /** Turn the tutor/debug toggle on or off (remembered). */
  setDebug(on: boolean): void;
  /** Load the cases again after an error. */
  retry(): void;
}

/**
 * Drive the session reducer.
 * @param api API client.
 * @returns State and commands.
 */
export function useSessionController(api: ApiClient): SessionController {
  const [state, dispatch] = useReducer(sessionReducer, undefined, () => createInitialState(loadDebugPref()));
  const [loadRequest, setLoadRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    dispatch({ type: "cases_requested" });
    // Health is optional: without it the tutor toggle stays hidden.
    Promise.all([api.getCases(controller.signal), api.getHealth(controller.signal).catch(() => null)])
      .then(([cases, health]) => dispatch({ type: "cases_loaded", cases, health }))
      .catch((error: unknown) => {
        // StrictMode's first effect run and unmounts abort; that is not a failure.
        if (controller.signal.aborted) return;
        dispatch({ type: "cases_failed", message: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [api, loadRequest]);

  const setDebug = useCallback((on: boolean) => {
    saveDebugPref(on);
    dispatch({ type: "debug_toggled", debug: on });
  }, []);
  const retry = useCallback(() => setLoadRequest((n) => n + 1), []);

  return { state, setDebug, retry };
}
