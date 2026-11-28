/**
 * The only place with side effects around the session reducer: loads cases + health on mount (and
 * on Retry), remembers the debug toggle, and runs the text encounter (create session, open turn,
 * student turns, End). A session starts only from the Start click handler, never from an effect:
 * StrictMode runs effects twice and would open two sessions.
 */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { PersonaId, SessionMode, TextTurnRequest } from "@vip/shared";
import { ApiRequestError, type ApiClient } from "../api/client.js";
import { loadDebugPref, saveDebugPref } from "./prefs.js";
import { canSend, createInitialState, effectiveDebug, sessionReducer, type Action, type State } from "./session.js";

export interface SessionController {
  state: State;
  /** Start a text interview with the chosen case and persona (call from a click handler). */
  start(caseId: string, personaId: PersonaId): void;
  /** Send the student's message; returns false (nothing sent) while a turn is open or no session runs. */
  send(text: string): boolean;
  /** End the interview: stops a running turn and tells the server. */
  end(): void;
  /** Leave the end screen or an error for the picker. */
  newSession(): void;
  /** Turn the tutor/debug toggle on or off (remembered). */
  setDebug(on: boolean): void;
  /** Choose the interview mode in the picker (sessions still run in text until the voice transport lands). */
  setMode(mode: SessionMode): void;
  /** After an error: start the same interview again, or reload the cases if none was running. */
  retry(): void;
}

/** Readable texts for the server's error codes (ApiError.error) that can stop an interview. */
const ERROR_TEXT: Record<string, string> = {
  unknown_case: "This case is not available on the server. Please choose another one.",
  unknown_persona: "This patient is not available on the server. Please choose another one.",
  engine_unavailable: "The patient is not available right now. Please try again.",
  session_not_found: "The interview has expired on the server. Please start a new one.",
  internal: "The server had a problem. Please try again.",
};

/**
 * Turn a rejection into a `failed` action.
 * @param error What the API call rejected with.
 * @returns The action.
 */
function failedAction(error: unknown): Action {
  if (error instanceof ApiRequestError) {
    const message = (error.code !== undefined && ERROR_TEXT[error.code]) || error.message;
    const action: Action = { type: "failed", message };
    if (error.code !== undefined) action.code = error.code;
    return action;
  }
  return { type: "failed", message: error instanceof Error ? error.message : String(error) };
}

/**
 * End a server session in the background; a failure is only logged (the server expires it on its own).
 * @param api API client.
 * @param sessionId Server session.
 * @returns Promise that always resolves.
 */
function endQuietly(api: ApiClient, sessionId: string): Promise<void> {
  return api
    .endSession(sessionId)
    .catch((error: unknown) => console.warn("[vip] ending the session on the server failed", error));
}

/**
 * Drive the session reducer.
 * @param api API client.
 * @returns State and commands.
 */
export function useSessionController(api: ApiClient): SessionController {
  const [state, dispatch] = useReducer(sessionReducer, undefined, () => createInitialState(loadDebugPref()));
  const [loadRequest, setLoadRequest] = useState(0);
  const stateRef = useRef(state);
  /** Bumped by start / end / newSession: results of an older encounter are dropped. */
  const epochRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const streamRef = useRef<AbortController | null>(null);

  // Synced during the commit, before paint: a click on a just-enabled button must see the new state.
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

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

  // A running turn stream is stopped when the app unmounts.
  useEffect(() => () => streamRef.current?.abort(), []);

  /**
   * Run one turn request and feed its events into the reducer.
   * @param sessionId Server session.
   * @param req Open or student turn.
   * @param epoch Encounter generation the turn belongs to.
   * @returns Nothing (the stream runs in the background).
   */
  const runTurn = useCallback(
    (sessionId: string, req: TextTurnRequest, epoch: number): void => {
      const controller = new AbortController();
      streamRef.current = controller;
      const current = () => !controller.signal.aborted && epoch === epochRef.current;
      api
        .streamTurn(sessionId, req, (event) => current() && dispatch({ type: "turn_event", event, at: Date.now() }), controller.signal)
        .then(() => current() && dispatch({ type: "turn_closed" }))
        .catch((error: unknown) => current() && dispatch(failedAction(error)))
        .finally(() => {
          if (streamRef.current === controller) streamRef.current = null;
        });
    },
    [api],
  );

  /**
   * Forget the current server session; one that may still run on the server (not ended by it or by
   * End) is ended in the background.
   * @returns Nothing.
   */
  const releaseSession = useCallback((): void => {
    const sessionId = sessionIdRef.current;
    sessionIdRef.current = null;
    if (sessionId && stateRef.current.phase !== "ended") void endQuietly(api, sessionId);
  }, [api]);

  const start = useCallback(
    (caseId: string, personaId: PersonaId) => {
      const epoch = ++epochRef.current;
      streamRef.current?.abort();
      releaseSession();
      const debug = effectiveDebug(stateRef.current);
      dispatch({ type: "start_requested", caseId, personaId });
      api
        .createSession({ caseId, personaId, mode: "text", debug })
        .then(({ sessionId }) => {
          // Ended or restarted while the session was being created: nobody will use it.
          if (epoch !== epochRef.current) {
            void endQuietly(api, sessionId);
            return;
          }
          sessionIdRef.current = sessionId;
          dispatch({ type: "session_created", sessionId });
          runTurn(sessionId, { kind: "open" }, epoch);
        })
        .catch((error: unknown) => epoch === epochRef.current && dispatch(failedAction(error)));
    },
    [api, runTurn, releaseSession],
  );

  const send = useCallback(
    (text: string) => {
      const sessionId = sessionIdRef.current;
      // streamRef guards two sends before the next commit updates stateRef.
      if (!sessionId || streamRef.current || !canSend(stateRef.current)) return false;
      dispatch({ type: "student_sent", text, at: Date.now() });
      runTurn(sessionId, { kind: "student", text }, epochRef.current);
      return true;
    },
    [runTurn],
  );

  const end = useCallback(() => {
    const sessionId = sessionIdRef.current;
    epochRef.current += 1;
    streamRef.current?.abort();
    sessionIdRef.current = null;
    dispatch({ type: "end_requested" });
    if (!sessionId) {
      dispatch({ type: "end_done" });
      return;
    }
    // The session ends here even if the server call fails.
    void endQuietly(api, sessionId).then(() => dispatch({ type: "end_done" }));
  }, [api]);

  const newSession = useCallback(() => {
    epochRef.current += 1;
    streamRef.current?.abort();
    releaseSession();
    dispatch({ type: "new_session" });
  }, [releaseSession]);

  const setDebug = useCallback((on: boolean) => {
    saveDebugPref(on);
    dispatch({ type: "debug_toggled", debug: on });
  }, []);

  const setMode = useCallback((mode: SessionMode) => dispatch({ type: "mode_selected", mode }), []);

  const retry = useCallback(() => {
    const { phase, session } = stateRef.current;
    if (phase === "error" && session) start(session.caseId, session.personaId);
    else setLoadRequest((n) => n + 1);
  }, [start]);

  return { state, start, send, end, newSession, setDebug, setMode, retry };
}
