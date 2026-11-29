/**
 * Session state machine (brief §5), one pure reducer:
 * idle → loadingCases → picking → connecting → active{listening|thinking|streaming|speaking} → ending → ended,
 * with error (Retry / Back, in voice also "Continue in text mode") from loading and from the encounter.
 * Text and voice share it: voice sessions are `active` once the room is connected and the patient
 * agent joined; the agent state drives `activity` and live subtitles are upserted into the transcript.
 * Student mode never holds tutor data: `turn_debug` events are dropped unless the session runs with
 * debug, and `session_ended.snapshot` / the end response are never stored. `patient_body` is student-safe
 * (felt wordings only, CONTRACTS §2 0.3.5) and kept in both modes. Diagnostic results (OD-10, #78) are stored while
 * the encounter runs, also when the student ordered by speech or chat (#135: the patient side places the order and
 * sends the result without a menu click), and the method then counts as ordered.
 */
import type {
  BodyPoint,
  CaseDebug,
  CaseSummary,
  DiagnosticMethod,
  DiagnosticResult,
  EmotionLabel,
  HealthResponse,
  PersonaId,
  ScriptedStudent,
  SessionMode,
  Setting,
  TextTurnEvent,
  VipStateEvent,
  VoicePipeline,
} from "@vip/shared";
import type { AgentActivity, TranscriptSegment, VoiceTransportEvent } from "../voice/transport.js";
import { defaultMode } from "./mode.js";

export type Phase = "idle" | "loadingCases" | "picking" | "connecting" | "active" | "ending" | "ended" | "error";

/**
 * What the patient side is doing in an active encounter. Text mode uses listening, thinking and
 * streaming; voice adds speaking (audio plays) and joining (the patient has not joined the call yet).
 */
export type Activity = "listening" | "thinking" | "streaming" | "speaking" | "joining";

/** Microphone of a voice session: on, off (muted), pending (being switched) or blocked (refused). */
export type MicState = "on" | "off" | "pending" | "blocked";

/** Connection details of a running voice session (null in text mode). */
export interface VoiceState {
  connection: "connecting" | "connected" | "reconnecting";
  /** The patient agent is in the room. */
  agentJoined: boolean;
  mic: MicState;
  /** True while "thinking" is shown only because the student stopped speaking (T-CM109); the agent state replaces it. */
  earlyThinking?: boolean;
}

export type TurnDebugEvent = Extract<VipStateEvent, { type: "turn_debug" }>;
export type EndReason = Extract<VipStateEvent, { type: "session_ended" }>["reason"];

/** One line of the conversation as shown in the transcript. */
export interface TranscriptLine {
  /**
   * `s-<index>` / `p-<index>`: derived from the transcript length, so a reducer run twice gives the
   * same id. Voice subtitles use `seg:<segment id>` and are updated in place.
   */
  id: string;
  role: "student" | "patient";
  text: string;
  /** False while the patient line is still streaming. */
  final: boolean;
  /** When the line started (epoch ms), shown as the time stamp; optional. */
  at?: number;
}

/** The running encounter. `caseId` names the diagnosis: kept for the API, never rendered in student mode. */
export interface SessionInfo {
  /** Null until POST /api/sessions answered. */
  sessionId: string | null;
  caseId: string;
  personaId: PersonaId;
  personaName: string;
  doorNote: string;
  setting?: Setting;
  /** Tutor view of this session: set at Start, switchable mid-session (#129); only with the server's debugAllowed. */
  debug: boolean;
  /** Set when the tutor view was switched on mid-session (#129): number of patient turns before that. */
  debugFromTurn?: number;
  /** Text or voice, fixed at Start. */
  mode: SessionMode;
  /** Voice pipeline asked for (tutor view only); unset = the server's default. */
  pipeline?: VoicePipeline;
  /** Scripted student of a Case lab start (#205); used by the tutor view only, absent otherwise. */
  script?: ScriptedStudent;
}

export interface State {
  phase: Phase;
  activity: Activity;
  /** A turn request (open or student) is in flight until turn_closed, failed, End or session end. */
  turnOpen: boolean;
  cases: CaseSummary[];
  health: HealthResponse | null;
  /** The remembered toggle; effective only if the server allows debug (see effectiveDebug). */
  debugPref: boolean;
  /** Interview mode chosen in the picker; preset by defaultMode when the cases arrive. */
  mode: SessionMode;
  /** Voice pipeline chosen in the tutor view's picker; null = the server's default. */
  pipelinePref: VoicePipeline | null;
  session: SessionInfo | null;
  /** Connection, agent and microphone of a voice session; null in text mode. */
  voice: VoiceState | null;
  transcript: TranscriptLine[];
  /** Latest `patient_emotion`: the only input of PatientView. */
  emotion: { label: EmotionLabel; intensity: number } | null;
  /** Raw `turn_debug` events; filled only when `session.debug`. */
  debugEvents: TurnDebugEvent[];
  /** The tutor case file (`case_debug`, CONTRACTS §2 0.3.7); stored only when `session.debug`. */
  caseDebug: CaseDebug | null;
  /** Latest `patient_body` list (where the patient said it hurts): the only input of the body figure's points. */
  bodyPoints: BodyPoint[];
  /** Diagnostic results of this encounter, one per ordered method (the latest answer wins). */
  results: Partial<Record<DiagnosticMethod, DiagnosticResult>>;
  /** Methods the student ordered in this encounter; a result for any other method is dropped. */
  ordered: Partial<Record<DiagnosticMethod, true>>;
  endReason: EndReason | null;
  /** Short hint that does not stop the encounter (e.g. "Please wait for the patient."). */
  notice: string | null;
  /** `offerTextMode` is true for errors of a voice session: the error view offers "Continue in text mode". */
  error: { message: string; offerTextMode: boolean } | null;
}

export type Action =
  | { type: "cases_requested" }
  | { type: "cases_loaded"; cases: CaseSummary[]; health: HealthResponse | null }
  | { type: "cases_failed"; message: string }
  | { type: "debug_toggled"; debug: boolean }
  /**
   * Tutor view switched on or off in the running session (#129). On needs `debugAllowed`; off drops the collected
   * `turn_debug` events, so a later turn_debug (none arrives) and the end screen hold no tutor data. `caseDebug`
   * is the case file the server returned for a text session.
   */
  | { type: "session_debug_set"; debug: boolean; caseDebug?: CaseDebug }
  | { type: "mode_selected"; mode: SessionMode }
  | { type: "pipeline_selected"; pipeline: VoicePipeline | null }
  /**
   * Start an interview. `mode` defaults to the picker's mode; `mode: "text"` also replaces a live
   * voice session (the text-mode way out).
   */
  | {
      type: "start_requested";
      caseId: string;
      personaId: PersonaId;
      mode?: SessionMode;
      /** A case that is not in the picker list (a Case lab case, #142): its summary comes with the action. */
      summary?: CaseSummary;
      /** Tutor flag of this session; default: the tutor toggle. `false` plays in student mode (Case lab, #168). */
      debug?: boolean;
      /** Scripted student of a Case lab start (#205); kept only in a tutor-view session. */
      script?: ScriptedStudent;
    }
  | { type: "session_created"; sessionId: string }
  | { type: "student_sent"; text: string; at?: number }
  | { type: "turn_event"; event: TextTurnEvent; at?: number }
  | { type: "turn_closed" }
  /** A voice transport event (its `state` events arrive as `turn_event` like in text mode). */
  | { type: "voice_event"; event: Exclude<VoiceTransportEvent, { type: "state" }>; at?: number }
  /** The microphone is being switched. */
  | { type: "mic_requested" }
  | { type: "failed"; message: string; code?: string }
  /** A hint that does not stop the encounter (e.g. a typed message that could not be sent). */
  | { type: "notice"; message: string }
  /** The student ordered a diagnostic (text: before the HTTP call; voice: before `vip.control`). */
  | { type: "order_sent"; method: DiagnosticMethod }
  /** The HTTP answer to a text-mode order (voice results arrive as a `diagnostic_result` state event). */
  | { type: "order_result"; result: DiagnosticResult }
  | { type: "end_requested" }
  | { type: "end_done" }
  | { type: "new_session" };

/** One revealed item of the tutor list "Revealed so far". */
export interface RevealedItem {
  id: string;
  kind: "fact" | "ice";
  /** Fact stage ("vague", "full", …) or ICE type ("idea", "concern", "expectation"). */
  stage: string;
  /** The wording the patient was given for it. */
  wording: string;
  /** Turn in which the current stage was heard. */
  turn: number;
}

const NOTICE_WAIT = "Please wait for the patient, then ask again.";
const NOTICE_TURN_ERROR = "The patient could not answer that. Please try again.";
/** Shown when a diagnostic order could not be sent; a later result of an order clears it. */
export const NOTICE_ORDER_FAILED = "The order could not be sent. Please try again.";

/** Fields of an encounter, cleared at Start and on New session. */
const NO_ENCOUNTER = {
  activity: "listening",
  turnOpen: false,
  session: null,
  voice: null,
  transcript: [],
  emotion: null,
  debugEvents: [],
  caseDebug: null,
  bodyPoints: [],
  results: {},
  ordered: {},
  endReason: null,
  notice: null,
  error: null,
} as const satisfies Partial<State>;

/**
 * Initial state.
 * @param debugPref The remembered debug toggle.
 * @returns State in phase idle.
 */
export function createInitialState(debugPref: boolean): State {
  return {
    ...NO_ENCOUNTER,
    phase: "idle",
    cases: [],
    health: null,
    debugPref,
    mode: "text",
    pipelinePref: null,
    transcript: [],
    debugEvents: [],
    caseDebug: null,
    bodyPoints: [],
  };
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
 * The tutor flag of a session to start: the toggle, or an explicit override that only needs the server to allow
 * debug (one rule for the reducer and the controller, so the request and `session.debug` always agree; #168).
 * @param state Current state.
 * @param override `false` = student mode; `true` = tutor data even with the toggle off; undefined = the toggle.
 * @returns The debug flag.
 */
export function sessionDebug(state: State, override?: boolean): boolean {
  return override === undefined ? effectiveDebug(state) : override && isDebugAllowed(state.health);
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
 * Whether the student may send a message now. Text mode waits for the open turn; typed input in
 * voice mode never waits for the patient (it interrupts).
 * @param state Current state.
 * @returns True when the encounter is active and, in text mode, no turn is in flight.
 */
export function canSend(state: State): boolean {
  return state.phase === "active" && (state.session?.mode === "voice" || !state.turnOpen);
}

/**
 * Map the agent's `lk.agent.state` to the session activity.
 * @param s Agent state.
 * @returns listening for listening and idle, joining for initializing, else the same state.
 */
export function toActivity(s: AgentActivity): Activity {
  switch (s) {
    case "initializing":
      return "joining";
    case "thinking":
      return "thinking";
    case "speaking":
      return "speaking";
    default:
      return "listening";
  }
}

/**
 * Whether the patient is talking right now (voice audio plays or a text reply streams).
 * @param state Current state.
 * @returns True for the activities speaking and streaming.
 */
export function isPatientSpeaking(state: State): boolean {
  return state.activity === "speaking" || state.activity === "streaming";
}

/**
 * Mark every still-open line as final (their partial text stays): the streaming patient line of a
 * text turn, or the open subtitles of a voice session.
 * @param transcript The transcript.
 * @returns The same array if nothing was open, else a copy with the lines finalised.
 */
function finaliseOpenLine(transcript: TranscriptLine[]): TranscriptLine[] {
  if (transcript.every((l) => l.final)) return transcript;
  return transcript.map((l) => (l.final ? l : { ...l, final: true }));
}

/**
 * Mark every still-open student line (a voice interim that never got its final) as final.
 * @param transcript The transcript.
 * @returns The same array if nothing was open, else a copy.
 */
function finaliseStudentInterims(transcript: TranscriptLine[]): TranscriptLine[] {
  if (!transcript.some((l) => l.role === "student" && !l.final)) return transcript;
  return transcript.map((l) => (l.role === "student" && !l.final ? { ...l, final: true } : l));
}

/**
 * Insert or update the line of one live subtitle segment (id `seg:<segment id>`). A new patient
 * segment first finalises open student interims; a final line stays final.
 * @param transcript The transcript.
 * @param segment The segment with its full text so far.
 * @param at Arrival time (epoch ms), used for a new line.
 * @returns The new transcript (the same array when nothing changed).
 */
function upsertSegment(transcript: TranscriptLine[], segment: TranscriptSegment, at: number | undefined): TranscriptLine[] {
  const id = `seg:${segment.id}`;
  const index = transcript.findIndex((l) => l.id === id);
  if (index >= 0) {
    const old = transcript[index]!;
    const final = old.final || segment.final;
    if (old.text === segment.text && old.final === final) return transcript;
    return transcript.map((l, i) => (i === index ? { ...l, text: segment.text, final } : l));
  }
  const base = segment.role === "patient" ? finaliseStudentInterims(transcript) : transcript;
  const line: TranscriptLine = { id, role: segment.role, text: segment.text, final: segment.final };
  if (at !== undefined) line.at = at;
  return [...base, line];
}

/**
 * Append a line with an id derived from the transcript length.
 * @param transcript The transcript.
 * @param role Speaker.
 * @param text Text.
 * @param final Whether the line is complete.
 * @param at Start time (epoch ms), if known.
 * @returns The new transcript.
 */
function appendLine(
  transcript: TranscriptLine[],
  role: TranscriptLine["role"],
  text: string,
  final: boolean,
  at: number | undefined,
): TranscriptLine[] {
  const line: TranscriptLine = { id: `${role === "student" ? "s" : "p"}-${transcript.length}`, role, text, final };
  if (at !== undefined) line.at = at;
  return [...transcript, line];
}

/**
 * Store a diagnostic result of the running encounter; the latest result per method wins and a stored result clears
 * the "order could not be sent" notice.
 * - `fromPatientSide` (a `diagnostic_result` state event from the server / agent): stored even without a menu click,
 *   because since #135 (D-CM53) the patient side places orders it heard in the student's words; the method is then
 *   marked ordered. The server only sends results of orders it placed.
 * - Otherwise (the HTTP answer to a menu order): stored only for a method the student ordered (#78).
 * @param state Current state.
 * @param result The result (already validated by the parser).
 * @param fromPatientSide Whether it came as a state event from the server / agent.
 * @returns The state with the result stored, or the same state if the encounter is over (or, for an HTTP answer,
 *   the method was not ordered).
 */
function storeResult(state: State, result: DiagnosticResult, fromPatientSide: boolean): State {
  if (!isLive(state.phase) || (!fromPatientSide && state.ordered[result.method] !== true)) return state;
  const notice = state.notice === NOTICE_ORDER_FAILED ? null : state.notice;
  return {
    ...state,
    notice,
    ordered: { ...state.ordered, [result.method]: true },
    results: { ...state.results, [result.method]: result },
  };
}

/**
 * Apply one `state` event of a text turn.
 * @param state Current state (phase active).
 * @param event The state event.
 * @returns The next state.
 */
function applyStateEvent(state: State, event: VipStateEvent): State {
  switch (event.type) {
    case "session_started":
      return state.session
        ? { ...state, session: { ...state.session, personaName: event.personaName, doorNote: event.doorNote } }
        : state;
    case "patient_emotion":
      return { ...state, emotion: { label: event.emotion, intensity: event.intensity } };
    case "turn_debug":
      return state.session?.debug ? { ...state, debugEvents: [...state.debugEvents, event] } : state;
    case "case_debug":
      return state.session?.debug ? { ...state, caseDebug: event.case } : state;
    case "patient_body":
      return { ...state, bodyPoints: event.points };
    case "diagnostic_result":
      return storeResult(state, event.result, true);
    case "session_ended":
      return {
        ...state,
        phase: "ended",
        endReason: event.reason,
        turnOpen: false,
        activity: "listening",
        transcript: finaliseOpenLine(state.transcript),
      };
    case "error":
      if (!event.recoverable) {
        return {
          ...state,
          phase: "error",
          turnOpen: false,
          transcript: finaliseOpenLine(state.transcript),
          error: { message: event.message, offerTextMode: state.session?.mode === "voice" },
        };
      }
      return {
        ...state,
        // In voice the agent state drives the activity.
        activity: state.session?.mode === "voice" ? state.activity : "listening",
        notice: NOTICE_TURN_ERROR,
        transcript: finaliseOpenLine(state.transcript),
      };
    default:
      return state;
  }
}

/**
 * Apply one voice transport event.
 * @param state Current state (phase connecting or active, voice session).
 * @param event The event.
 * @param at Arrival time (epoch ms), if known.
 * @returns The next state.
 */
function applyVoiceEvent(
  state: State,
  event: Exclude<VoiceTransportEvent, { type: "state" }>,
  at: number | undefined,
): State {
  const voice = state.voice;
  if (!voice) return state;
  switch (event.type) {
    case "connection": {
      if (event.state === "disconnected") return state; // the controller decides: end screen or error
      return joinedCheck({ ...state, voice: { ...voice, connection: event.state } });
    }
    case "agent":
      return joinedCheck({ ...state, voice: { ...voice, agentJoined: event.joined } });
    case "agent_state": {
      const activity = toActivity(event.state);
      const transcript =
        activity === "thinking" || activity === "speaking" ? finaliseStudentInterims(state.transcript) : state.transcript;
      return { ...state, activity, transcript, voice: voice.earlyThinking ? { ...voice, earlyThinking: false } : voice };
    }
    case "student_speech": {
      // T-CM109: show "thinking" at the student's end of speech instead of after the endpointing wait. Only from
      // listening (never over a patient who is speaking), and only while the mic is on; undone when the student
      // speaks on, or when the agent never reacted (timeout), so it cannot stick.
      if (event.state === "ended") {
        if (state.phase !== "active" || state.activity !== "listening" || voice.mic !== "on") return state;
        return { ...state, activity: "thinking", voice: { ...voice, earlyThinking: true } };
      }
      if (!voice.earlyThinking) return state;
      return { ...state, activity: "listening", voice: { ...voice, earlyThinking: false } };
    }
    case "transcription": {
      const transcript = upsertSegment(state.transcript, event.segment, at);
      return transcript === state.transcript ? state : { ...state, transcript };
    }
    case "mic": {
      const mic: MicState = event.error !== undefined && !event.enabled ? "blocked" : event.enabled ? "on" : "off";
      return { ...state, voice: { ...voice, mic } };
    }
    default:
      return state;
  }
}

/**
 * Move a connecting voice session to active once the room is connected and the agent joined; the
 * patient then listens until its agent state says otherwise.
 * @param state State after a connection or agent change.
 * @returns The state, active if both conditions hold.
 */
function joinedCheck(state: State): State {
  const voice = state.voice;
  if (state.phase !== "connecting" || !voice || voice.connection !== "connected" || !voice.agentJoined) return state;
  return { ...state, phase: "active", activity: state.activity === "joining" ? "listening" : state.activity };
}

/**
 * Apply one event of a text turn.
 * @param state Current state (phase active).
 * @param event The event.
 * @param at Arrival time (epoch ms), if known.
 * @returns The next state.
 */
function applyTurnEvent(state: State, event: TextTurnEvent, at: number | undefined): State {
  switch (event.type) {
    case "patient_delta": {
      const last = state.transcript.at(-1);
      const transcript =
        last && last.role === "patient" && !last.final
          ? [...state.transcript.slice(0, -1), { ...last, text: last.text + event.text }]
          : appendLine(state.transcript, "patient", event.text, false, at);
      return { ...state, activity: "streaming", transcript };
    }
    case "patient_done": {
      const last = state.transcript.at(-1);
      const transcript =
        last && last.role === "patient" && !last.final
          ? [...state.transcript.slice(0, -1), { ...last, text: event.text, final: true }]
          : appendLine(state.transcript, "patient", event.text, true, at);
      return { ...state, activity: "listening", transcript };
    }
    case "state":
      return applyStateEvent(state, event.event);
    case "error":
      return { ...state, activity: "listening", notice: NOTICE_TURN_ERROR, transcript: finaliseOpenLine(state.transcript) };
    default:
      return state;
  }
}

/**
 * Whether the phase belongs to a running encounter that still receives turn results.
 * @param phase Current phase.
 * @returns True for connecting and active.
 */
function isLive(phase: Phase): boolean {
  return phase === "connecting" || phase === "active";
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
      return { ...state, ...NO_ENCOUNTER, phase: "loadingCases" };
    case "cases_loaded":
      if (state.phase !== "loadingCases") return state;
      return {
        ...state,
        phase: "picking",
        cases: action.cases,
        health: action.health,
        mode: defaultMode(action.health, false),
        error: null,
      };
    case "cases_failed":
      if (state.phase !== "loadingCases") return state;
      return { ...state, phase: "error", error: { message: action.message, offerTextMode: false } };
    case "debug_toggled":
      return { ...state, debugPref: action.debug };
    case "session_debug_set": {
      if (!state.session || (state.phase !== "active" && state.phase !== "connecting")) return state;
      if (action.debug && !isDebugAllowed(state.health)) return state;
      if (action.debug === state.session.debug) {
        return action.debug && action.caseDebug ? { ...state, caseDebug: action.caseDebug } : state;
      }
      if (!action.debug) {
        const { debugFromTurn: _dropped, ...rest } = state.session;
        return { ...state, session: { ...rest, debug: false }, debugEvents: [], caseDebug: null };
      }
      const turns = state.transcript.filter((l) => l.role === "patient").length;
      return {
        ...state,
        session: { ...state.session, debug: true, debugFromTurn: turns },
        ...(action.caseDebug ? { caseDebug: action.caseDebug } : {}),
      };
    }
    case "mode_selected":
      return { ...state, mode: action.mode };
    case "pipeline_selected":
      return { ...state, pipelinePref: action.pipeline };
    case "start_requested": {
      const mode = action.mode ?? state.mode;
      const toText = mode === "text" && isLive(state.phase) && state.session?.mode === "voice";
      if (state.phase !== "picking" && state.phase !== "error" && !toText) return state;
      const summary = action.summary ?? state.cases.find((c) => c.caseId === action.caseId);
      const persona = summary?.personas.find((p) => p.personaId === action.personaId);
      if (!summary || !persona) return state;
      const debug = sessionDebug(state, action.debug);
      const session: SessionInfo = {
        sessionId: null,
        caseId: summary.caseId,
        personaId: persona.personaId,
        personaName: persona.name,
        doorNote: summary.doorNote,
        setting: summary.setting,
        debug,
        mode,
      };
      if (mode === "voice" && debug && state.pipelinePref) session.pipeline = state.pipelinePref;
      if (debug && action.script) session.script = action.script;
      return {
        ...state,
        ...NO_ENCOUNTER,
        phase: "connecting",
        // The picker's choice stays (#168): a Case lab Play, or a switch-to-text from a failed call, does not flip
        // the picker; the session has its own mode. Only replacing a live voice call by text sets the mode to text.
        mode: toText ? mode : state.mode,
        activity: mode === "voice" ? "joining" : "thinking",
        voice: mode === "voice" ? { connection: "connecting", agentJoined: false, mic: "pending" } : null,
        session,
      };
    }
    case "session_created":
      if (state.phase !== "connecting" || !state.session || state.session.sessionId !== null) return state;
      return {
        ...state,
        // Text mode opens the first turn with the request; in voice the agent speaks on its own.
        turnOpen: state.session.mode === "text",
        session: { ...state.session, sessionId: action.sessionId },
      };
    case "student_sent":
      if (!canSend(state)) return state;
      if (state.session?.mode === "voice") {
        // Typed input in a call: the agent does not echo it; agent state and turns stay agent-driven.
        return { ...state, notice: null, transcript: appendLine(state.transcript, "student", action.text, true, action.at) };
      }
      return {
        ...state,
        activity: "thinking",
        turnOpen: true,
        notice: null,
        transcript: appendLine(state.transcript, "student", action.text, true, action.at),
      };
    case "turn_event":
      if (!isLive(state.phase)) return state;
      // A voice session becomes active only through connection + agent join.
      return applyTurnEvent(
        state.session?.mode === "voice" ? state : { ...state, phase: "active" },
        action.event,
        action.at,
      );
    case "voice_event":
      if (!isLive(state.phase)) return state;
      return applyVoiceEvent(state, action.event, action.at);
    case "mic_requested":
      if (!isLive(state.phase) || !state.voice) return state;
      return { ...state, voice: { ...state.voice, mic: "pending" } };
    case "turn_closed":
      if (!isLive(state.phase)) return state;
      return {
        ...state,
        phase: "active",
        activity: "listening",
        turnOpen: false,
        transcript: finaliseOpenLine(state.transcript),
      };
    case "failed": {
      if (!isLive(state.phase)) return state;
      const transcript = finaliseOpenLine(state.transcript);
      if (action.code === "session_ended") {
        return { ...state, phase: "ended", turnOpen: false, activity: "listening", transcript };
      }
      if (action.code === "turn_in_flight" && state.phase === "active") {
        // The server never heard the last student line: drop it so the transcript stays what was said.
        const last = transcript.at(-1);
        return {
          ...state,
          turnOpen: false,
          activity: "listening",
          notice: NOTICE_WAIT,
          transcript: last?.role === "student" ? transcript.slice(0, -1) : transcript,
        };
      }
      return {
        ...state,
        phase: "error",
        turnOpen: false,
        transcript,
        error: { message: action.message, offerTextMode: state.session?.mode === "voice" },
      };
    }
    case "notice":
      return isLive(state.phase) ? { ...state, notice: action.message } : state;
    case "order_sent":
      if (!isLive(state.phase) || state.ordered[action.method] === true) return state;
      return { ...state, ordered: { ...state.ordered, [action.method]: true } };
    case "order_result":
      return storeResult(state, action.result, false);
    case "end_requested":
      if (!isLive(state.phase)) return state;
      return {
        ...state,
        phase: "ending",
        turnOpen: false,
        activity: "listening",
        transcript: finaliseOpenLine(state.transcript),
      };
    case "end_done":
      if (state.phase !== "ending") return state;
      return { ...state, phase: "ended", endReason: state.endReason ?? "user" };
    case "new_session":
      return { ...state, ...NO_ENCOUNTER, phase: state.cases.length > 0 ? "picking" : "idle" };
    default:
      return state;
  }
}

/**
 * The tutor list "Revealed so far": every fact / ICE item the student has heard (commit), with the
 * wording the patient was given (the turn's release). One entry per item, in order of first reveal,
 * updated to its latest stage.
 * @param events Raw `turn_debug` events of the session (empty in student mode).
 * @returns The revealed items.
 */
export function revealedSoFar(events: TurnDebugEvent[]): RevealedItem[] {
  const items = new Map<string, RevealedItem>();
  for (const event of events) {
    const turn = event.debug.turn;
    for (const heard of event.commit.revealed) {
      const release = event.debug.released.find((r) => r.id === heard.id);
      items.set(heard.id, { id: heard.id, kind: "fact", stage: heard.stage, wording: release?.say ?? "", turn });
    }
    for (const id of event.commit.iceRevealed) {
      const release = event.debug.iceReleased.find((r) => r.id === id);
      items.set(id, { id, kind: "ice", stage: release?.type ?? "ice", wording: release?.text ?? "", turn });
    }
  }
  return [...items.values()];
}
