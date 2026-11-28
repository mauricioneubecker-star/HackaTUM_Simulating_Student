/**
 * Session state machine (brief §5), one pure reducer. Picker part: idle → loadingCases → picking,
 * a failed load → error (Retry → loadingCases), and the tutor/debug toggle. The encounter phases
 * (connecting, active, ending, ended) are added with text mode.
 */
import type { CaseSummary, HealthResponse } from "@vip/shared";

export type Phase = "idle" | "loadingCases" | "picking" | "error";

/** One line of the conversation as shown in the transcript. */
export interface TranscriptLine {
  id: string;
  role: "student" | "patient";
  text: string;
  /** False while the patient line is still streaming. */
  final: boolean;
  /** When the line started (epoch ms), shown as the time stamp; optional. */
  at?: number;
}

export interface State {
  phase: Phase;
  cases: CaseSummary[];
  health: HealthResponse | null;
  /** The remembered toggle; effective only if the server allows debug (see effectiveDebug). */
  debugPref: boolean;
  error: { message: string } | null;
}

export type Action =
  | { type: "cases_requested" }
  | { type: "cases_loaded"; cases: CaseSummary[]; health: HealthResponse | null }
  | { type: "cases_failed"; message: string }
  | { type: "debug_toggled"; debug: boolean };

/**
 * Initial state.
 * @param debugPref The remembered debug toggle.
 * @returns State in phase idle.
 */
export function createInitialState(debugPref: boolean): State {
  return { phase: "idle", cases: [], health: null, debugPref, error: null };
}

/**
 * Whether the server allows tutor/debug data (CONTRACTS §4 `HealthResponse.debugAllowed`, optional).
 * @param health Health response, or null if unknown.
 * @returns True only for `debugAllowed === true`.
 */
export function isDebugAllowed(health: HealthResponse | null): boolean {
  return health?.debugAllowed === true;
}

/**
 * Whether tutor view is on: the toggle is on and the server allows it.
 * @param state Current state.
 * @returns The effective debug flag.
 */
export function effectiveDebug(state: State): boolean {
  return state.debugPref && isDebugAllowed(state.health);
}

/**
 * Apply one action. Pure; actions that do not fit the current phase return the same state.
 * @param state Current state.
 * @param action The action.
 * @returns The next state.
 */
export function sessionReducer(state: State, action: Action): State {
  switch (action.type) {
    case "cases_requested":
      return { ...state, phase: "loadingCases", error: null };
    case "cases_loaded":
      if (state.phase !== "loadingCases") return state;
      return { ...state, phase: "picking", cases: action.cases, health: action.health, error: null };
    case "cases_failed":
      if (state.phase !== "loadingCases") return state;
      return { ...state, phase: "error", error: { message: action.message } };
    case "debug_toggled":
      return { ...state, debugPref: action.debug };
    default:
      return state;
  }
}
