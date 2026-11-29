/**
 * The only place with side effects around the session reducer: loads cases + health on mount (and
 * on Retry), remembers the debug toggle, and runs the encounter. Text: create session, open turn,
 * student turns, End. Voice: create the transport and unlock audio inside the Start click, create
 * the voice session, connect, switch the microphone on, feed transport events into the reducer and
 * watch for the patient not joining, leaving or the connection dropping. A session starts only from
 * a click handler, never from an effect: StrictMode runs effects twice and would open two sessions.
 */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { Room } from "livekit-client";
import type { CaseSummary, DiagnosticMethod, ImagingRegion, PersonaId, ScriptedStudent, SessionMode, TextTurnRequest, VipStateEvent, VoicePipeline } from "@vip/shared";
import { ApiRequestError, type ApiClient } from "../api/client.js";
import { createLazyTransport } from "../voice/lazyTransport.js";
import type { AvatarVideo, VoiceTransport, VoiceTransportEvent, VoiceTransportFactory } from "../voice/transport.js";
import { loadDebugPref, saveDebugPref } from "./prefs.js";
import {
  canSend,
  createInitialState,
  effectiveDebug,
  isDebugAllowed,
  sessionDebug,
  NOTICE_ORDER_FAILED,
  sessionReducer,
  type Action,
  type State,
} from "./session.js";

export interface SessionController {
  state: State;
  /**
   * Start an interview with the chosen case and persona (call from a click handler).
   * `mode` defaults to the picker's mode. `summary` is for a case outside the picker list (Case lab, text only).
   * `debug` overrides the tutor toggle for this session (`false` = student mode; #168).
   */
  start(caseId: string, personaId: PersonaId, mode?: SessionMode, summary?: CaseSummary, debug?: boolean, script?: ScriptedStudent): void;
  /** Send the student's message; returns false (nothing sent) while a turn is open or no session runs. */
  send(text: string): boolean;
  /**
   * Order a diagnostic (OD-10): text mode over POST /order, voice mode over `vip.control`. Allowed while the patient
   * answers; returns false (nothing sent) unless the encounter is active. `region` (X-ray / MRI, #133) goes along in
   * both modes.
   */
  order(method: DiagnosticMethod, region?: ImagingRegion): boolean;
  /** End the interview: stops a running turn or leaves the call, and tells the server (text). */
  end(): void;
  /** Leave the end screen or an error for the picker. */
  newSession(): void;
  /** Turn the tutor/debug toggle on or off (remembered). */
  setDebug(on: boolean): void;
  /** Switch the tutor view of the running session on or off (#129); text: HTTP, voice: `vip.control set_debug`. */
  setSessionDebug(on: boolean): void;
  /** Choose the interview mode in the picker. */
  setMode(mode: SessionMode): void;
  /** Choose the voice pipeline (tutor view); null = the server's default. */
  setPipeline(pipeline: VoicePipeline | null): void;
  /** Mute or unmute the microphone of a voice session; a blocked one is asked for again. */
  toggleMic(): void;
  /** Leave the voice session (running or failed, not ending) and start a text interview with the same case and persona. */
  switchToText(): void;
  /** After an error: start the same interview again (same mode), or reload the cases if none was running. */
  retry(): void;
  /** The LiveKit room of the current voice transport, for audio playback; undefined otherwise. */
  voiceRoom: Room | undefined;
  /** The live avatar's video of the current voice session (#93); undefined without avatar (SVG face). */
  avatarVideo: AvatarVideo | undefined;
}

export interface SessionControllerOptions {
  /** Creates the voice transport of a session (default: LiveKit, its code loaded on demand). */
  createVoiceTransport?: VoiceTransportFactory;
  /** How long after connecting the patient agent may take to join (default 15 s). */
  joinTimeoutMs?: number;
  /** How long after the agent left a late `session_ended` may still arrive (default 1.5 s). */
  agentLeftGraceMs?: number;
  /** How long End waits for the agent's `session_ended` before leaving the room anyway (default 3 s). */
  endWaitMs?: number;
  /** How long an agent-side end trigger waits for the exit line to finish speaking (default 10 s). */
  drainMaxMs?: number;
}

/** Readable texts for the server's error codes (ApiError.error) that can stop an interview. */
const ERROR_TEXT: Record<string, string> = {
  unknown_case: "This case is not available on the server. Please choose another one.",
  unknown_persona: "This patient is not available on the server. Please choose another one.",
  engine_unavailable: "The patient is not available right now. Please try again.",
  session_not_found: "The interview has expired on the server. Please start a new one.",
  internal: "The server had a problem. Please try again.",
};

const NOTICE_SEND_FAILED = "Your message could not be sent. Please try again.";
const VOICE_UNAVAILABLE = "Voice is not available.";
const VOICE_NOT_JOINED = "The patient did not join.";
const VOICE_AGENT_LEFT = "The patient left the call.";
const VOICE_CONNECTION_LOST = "The voice connection was lost.";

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
 * Turn a failed voice start (session request, connect) into a `failed` action. A 503
 * `voice_unavailable` and every connect failure read "Voice is not available."; other API errors
 * keep their text.
 * @param error What the call rejected with.
 * @returns The action.
 */
function failedVoiceAction(error: unknown): Action {
  if (error instanceof ApiRequestError && error.code !== "voice_unavailable") return failedAction(error);
  const action: Action = { type: "failed", message: VOICE_UNAVAILABLE };
  if (error instanceof ApiRequestError && error.code !== undefined) action.code = error.code;
  return action;
}

/**
 * End a server session in the background; a failure is only logged (the server expires it on its own).
 * @param api API client.
 * @param sessionId Server session (text mode only: the server ends voice sessions through the room).
 * @returns Promise that always resolves.
 */
function endQuietly(api: ApiClient, sessionId: string): Promise<void> {
  return api
    .endSession(sessionId)
    .catch((error: unknown) => console.warn("[vip] ending the session on the server failed", error));
}

/** The voice transport of the running session and what belongs to it. */
interface VoiceRun {
  transport: VoiceTransport;
  /** Encounter generation the transport belongs to. */
  epoch: number;
  /** Removes the controller's transport listener. */
  unsubscribe: () => void;
  /** Aborts a pending connect. */
  abort: AbortController;
  agentJoined: boolean;
  /**
   * `session_ended` from the agent that is not shown yet: an end trigger waits until the exit line is
   * spoken, the agent leaves, the connection drops or `drainMaxMs` passed (end flows, S1.8).
   */
  pendingEnd: Extract<VipStateEvent, { type: "session_ended" }> | null;
  /** The student pressed End: the handshake owns the run, transport events only resolve `endWaiter`. */
  ending: boolean;
  /** Resolves the End handshake's wait (set while `ending`). */
  endWaiter: (() => void) | undefined;
  drainTimer: ReturnType<typeof setTimeout> | undefined;
  /** Message of the last recoverable `error` event, shown if the agent then leaves. */
  lastRecoverableError: string | null;
  joinTimer: ReturnType<typeof setTimeout> | undefined;
  leftTimer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * Create the default transport: LiveKit, with its code loaded on demand.
 * @returns A new transport.
 */
const defaultVoiceTransport: VoiceTransportFactory = () => createLazyTransport();

/**
 * Drive the session reducer.
 * @param api API client.
 * @param opts Voice transport factory and timeouts (tests shorten or fake them).
 * @returns State and commands.
 */
export function useSessionController(api: ApiClient, opts: SessionControllerOptions = {}): SessionController {
  const createVoiceTransport = opts.createVoiceTransport ?? defaultVoiceTransport;
  const joinTimeoutMs = opts.joinTimeoutMs ?? 15_000;
  const agentLeftGraceMs = opts.agentLeftGraceMs ?? 1_500;
  const endWaitMs = opts.endWaitMs ?? 3_000;
  const drainMaxMs = opts.drainMaxMs ?? 10_000;
  const [state, dispatch] = useReducer(sessionReducer, undefined, () => createInitialState(loadDebugPref()));
  const [loadRequest, setLoadRequest] = useState(0);
  const [voiceRoom, setVoiceRoom] = useState<Room | undefined>(undefined);
  const [avatarVideo, setAvatarVideo] = useState<AvatarVideo | undefined>(undefined);
  const stateRef = useRef(state);
  /** Bumped by start / end / newSession: results of an older encounter are dropped. */
  const epochRef = useRef(0);
  /** Text sessions only: voice session ids never reach api.endSession (the server refuses them). */
  const sessionIdRef = useRef<string | null>(null);
  /** Summary of the running case when it is not in the picker list (Case lab, #142). */
  const extraCaseRef = useRef<CaseSummary | undefined>(undefined);
  const streamRef = useRef<AbortController | null>(null);
  const voiceRef = useRef<VoiceRun | null>(null);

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

  /**
   * Leave the voice room of the running session, if any: stop listening, cancel its timers and a
   * pending connect, disconnect. The audio room stays mounted until the disconnect finished.
   * @returns Resolves once disconnected.
   */
  const releaseVoice = useCallback((): Promise<void> => {
    const run = voiceRef.current;
    if (!run) return Promise.resolve();
    voiceRef.current = null;
    clearTimeout(run.joinTimer);
    clearTimeout(run.leftTimer);
    clearTimeout(run.drainTimer);
    run.endWaiter?.();
    run.unsubscribe();
    run.abort.abort();
    setAvatarVideo(undefined);
    return run.transport
      .disconnect()
      .catch((error: unknown) => console.warn("[vip] leaving the voice room failed", error))
      .finally(() => setVoiceRoom((room) => (room === run.transport.audioRoom ? undefined : room)));
  }, []);

  // A running turn stream and a voice call are stopped when the app unmounts.
  useEffect(
    () => () => {
      streamRef.current?.abort();
      void releaseVoice();
    },
    [releaseVoice],
  );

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
   * Forget the current text session; one that may still run on the server (not ended by it or by
   * End) is ended in the background.
   * @returns Nothing.
   */
  const releaseSession = useCallback((): void => {
    const sessionId = sessionIdRef.current;
    sessionIdRef.current = null;
    if (sessionId && stateRef.current.phase !== "ended") void endQuietly(api, sessionId);
  }, [api]);

  /**
   * Stop the voice session with an error (the error view offers text mode).
   * @param run The voice run that failed; ignored if it is no longer the current one.
   * @param action The `failed` action.
   * @returns Nothing.
   */
  const failVoice = useCallback(
    (run: VoiceRun, action: Action): void => {
      if (voiceRef.current !== run) return;
      void releaseVoice();
      dispatch(action);
    },
    [releaseVoice],
  );

  /**
   * The agent ended the session and is gone (or the room closed): show the end screen.
   * @param run The voice run.
   * @param event The held `session_ended`.
   * @returns Nothing.
   */
  const finishVoice = useCallback(
    (run: VoiceRun, event: Extract<VipStateEvent, { type: "session_ended" }>): void => {
      if (voiceRef.current !== run) return;
      void releaseVoice();
      dispatch({ type: "turn_event", event: { type: "state", event }, at: Date.now() });
    },
    [releaseVoice],
  );

  /**
   * Handle one transport event of a voice run.
   * @param run The voice run the event belongs to.
   * @param e The event.
   * @returns Nothing.
   */
  const onVoiceEvent = useCallback(
    (run: VoiceRun, e: VoiceTransportEvent): void => {
      if (voiceRef.current !== run || run.epoch !== epochRef.current) return;
      if (run.ending) {
        // End handshake: only the agent's session_ended or the room closing matters now.
        const done = (e.type === "state" && e.event.type === "session_ended") || (e.type === "connection" && e.state === "disconnected");
        if (done) run.endWaiter?.();
        return;
      }
      const at = Date.now();
      switch (e.type) {
        case "connection":
          if (e.state === "disconnected") {
            if (e.byUser) return;
            if (run.pendingEnd) finishVoice(run, run.pendingEnd);
            else failVoice(run, { type: "failed", message: VOICE_CONNECTION_LOST });
            return;
          }
          dispatch({ type: "voice_event", event: e, at });
          if (e.state === "connected" && !run.agentJoined && run.joinTimer === undefined) {
            run.joinTimer = setTimeout(() => failVoice(run, { type: "failed", message: VOICE_NOT_JOINED }), joinTimeoutMs);
          }
          return;
        case "agent":
          run.agentJoined = e.joined;
          if (e.joined) {
            clearTimeout(run.joinTimer);
            clearTimeout(run.leftTimer);
            run.leftTimer = undefined;
          } else if (run.pendingEnd) {
            finishVoice(run, run.pendingEnd);
            return;
          } else {
            // The agent publishes session_ended without awaiting it: give a late one a moment.
            run.leftTimer = setTimeout(
              () => failVoice(run, { type: "failed", message: run.lastRecoverableError ?? VOICE_AGENT_LEFT }),
              agentLeftGraceMs,
            );
          }
          dispatch({ type: "voice_event", event: e, at });
          return;
        case "state": {
          const event = e.event;
          if (event.type === "session_ended") {
            run.pendingEnd = event;
            // An end trigger lets the exit line finish; every other reason ends the call at once.
            const drain = event.reason === "end_trigger" && stateRef.current.activity === "speaking" && run.agentJoined;
            if (!drain) finishVoice(run, event);
            else run.drainTimer ??= setTimeout(() => finishVoice(run, event), drainMaxMs);
            return;
          }
          if (event.type === "error" && event.recoverable) run.lastRecoverableError = event.message;
          dispatch({ type: "turn_event", event: { type: "state", event }, at });
          if (event.type === "error" && !event.recoverable) void releaseVoice();
          return;
        }
        case "avatar_video":
          // #93: not session state; PatientView renders it (SVG face when null).
          setAvatarVideo(e.video ?? undefined);
          return;
        case "agent_state":
          dispatch({ type: "voice_event", event: e, at });
          // The exit line after an end trigger is done.
          if (run.pendingEnd && e.state !== "speaking") finishVoice(run, run.pendingEnd);
          return;
        default:
          dispatch({ type: "voice_event", event: e, at });
      }
    },
    [failVoice, finishVoice, releaseVoice, joinTimeoutMs, agentLeftGraceMs, drainMaxMs],
  );

  /**
   * Start a voice session: transport and audio unlock synchronously (inside the click), then the
   * session request, connect and microphone.
   * @param caseId Case.
   * @param personaId Persona.
   * @param epoch Encounter generation.
   * @param debugOverride Tutor flag for this session instead of the toggle (`false` = student mode).
   * @returns Nothing.
   */
  const startVoice = useCallback(
    (caseId: string, personaId: PersonaId, epoch: number, debugOverride?: boolean, summary?: CaseSummary, script?: ScriptedStudent): void => {
      const before = stateRef.current;
      const debug = sessionDebug(before, debugOverride);
      const pipeline = debug ? before.pipelinePref : null;
      dispatch({ type: "start_requested", caseId, personaId, mode: "voice", debug, ...(summary ? { summary } : {}), ...(script ? { script } : {}) });
      let transport: VoiceTransport;
      try {
        transport = createVoiceTransport();
        transport.unlockAudio();
      } catch (error) {
        dispatch(failedVoiceAction(error));
        return;
      }
      const run: VoiceRun = {
        transport,
        epoch,
        unsubscribe: () => undefined,
        abort: new AbortController(),
        agentJoined: false,
        pendingEnd: null,
        ending: false,
        endWaiter: undefined,
        drainTimer: undefined,
        lastRecoverableError: null,
        joinTimer: undefined,
        leftTimer: undefined,
      };
      run.unsubscribe = transport.on((e) => onVoiceEvent(run, e));
      voiceRef.current = run;
      setVoiceRoom(transport.audioRoom);
      api
        .createSession({ caseId, personaId, mode: "voice", debug, ...(pipeline ? { pipeline } : {}) })
        .then(async (created) => {
          if (voiceRef.current !== run) return;
          if (created.mode !== "voice") {
            void endQuietly(api, created.sessionId);
            throw new Error(VOICE_UNAVAILABLE);
          }
          dispatch({ type: "session_created", sessionId: created.sessionId });
          await transport.connect({ livekitUrl: created.livekitUrl, token: created.token }, run.abort.signal);
          if (voiceRef.current !== run) return;
          // The room exists by now even if the LiveKit code was still loading at the click.
          setVoiceRoom(transport.audioRoom);
          await transport.setMicrophone(true);
        })
        .catch((error: unknown) => failVoice(run, failedVoiceAction(error)));
    },
    [api, createVoiceTransport, onVoiceEvent, failVoice],
  );

  const start = useCallback(
    (caseId: string, personaId: PersonaId, mode: SessionMode = stateRef.current.mode, summary?: CaseSummary, debugOverride?: boolean, script?: ScriptedStudent) => {
      const epoch = ++epochRef.current;
      // Retry / switch-to-text restart the same case: keep the summary of a case that is not in the picker list.
      const extra = summary ?? (extraCaseRef.current?.caseId === caseId ? extraCaseRef.current : undefined);
      extraCaseRef.current = extra;
      streamRef.current?.abort();
      releaseSession();
      void releaseVoice();
      if (mode === "voice") {
        startVoice(caseId, personaId, epoch, debugOverride, extra, script);
        return;
      }
      const debug = sessionDebug(stateRef.current, debugOverride);
      dispatch({ type: "start_requested", caseId, personaId, mode: "text", debug, ...(extra ? { summary: extra } : {}), ...(script ? { script } : {}) });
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
    [api, runTurn, releaseSession, releaseVoice, startVoice],
  );

  const send = useCallback(
    (text: string) => {
      const sessionId = sessionIdRef.current;
      const run = voiceRef.current;
      if (run) {
        // Typed input in a call goes on lk.chat; it is never blocked by the agent state (it interrupts).
        if (run.ending || !canSend(stateRef.current)) return false;
        dispatch({ type: "student_sent", text, at: Date.now() });
        run.transport.sendText(text).catch((error: unknown) => {
          console.warn("[vip] sending typed text failed", error);
          if (voiceRef.current === run) dispatch({ type: "notice", message: NOTICE_SEND_FAILED });
        });
        return true;
      }
      // streamRef guards two sends before the next commit updates stateRef.
      if (!sessionId || streamRef.current || !canSend(stateRef.current)) return false;
      dispatch({ type: "student_sent", text, at: Date.now() });
      runTurn(sessionId, { kind: "student", text }, epochRef.current);
      return true;
    },
    [runTurn],
  );

  const order = useCallback(
    (method: DiagnosticMethod, region?: ImagingRegion): boolean => {
      if (stateRef.current.phase !== "active") return false;
      const run = voiceRef.current;
      if (run) {
        // The result comes back as a vip.state diagnostic_result; during the End handshake nothing is sent.
        if (run.ending) return false;
        dispatch({ type: "order_sent", method });
        run.transport.sendControl(region ? { type: "order", method, region } : { type: "order", method }).catch((error: unknown) => {
          console.warn("[vip] sending the order failed", error);
          if (voiceRef.current === run) dispatch({ type: "notice", message: NOTICE_ORDER_FAILED });
        });
        return true;
      }
      const sessionId = sessionIdRef.current;
      if (!sessionId) return false;
      const epoch = epochRef.current;
      dispatch({ type: "order_sent", method });
      // A running turn does not block an order; the result never touches the turn.
      api
        .order(sessionId, method, region)
        .then((result) => epoch === epochRef.current && dispatch({ type: "order_result", result }))
        .catch((error: unknown) => {
          console.warn("[vip] the order failed", error);
          if (epoch !== epochRef.current) return;
          // The encounter has ended on the server: the same path as a turn that gets session_ended.
          if (error instanceof ApiRequestError && error.code === "session_ended") dispatch(failedAction(error));
          else dispatch({ type: "notice", message: NOTICE_ORDER_FAILED });
        });
      return true;
    },
    [api],
  );

  /**
   * End click in a voice call: send `end_session` on `vip.control`, wait up to `endWaitMs` for the
   * agent's `session_ended` (or the room closing), leave the room, show the end screen. A failed send
   * (room not connected yet) skips the wait.
   * @param run The voice run.
   * @returns Resolves once the end screen was requested.
   */
  const endVoice = useCallback(
    async (run: VoiceRun): Promise<void> => {
      run.epoch = epochRef.current;
      run.ending = true;
      run.pendingEnd = null;
      clearTimeout(run.joinTimer);
      clearTimeout(run.leftTimer);
      clearTimeout(run.drainTimer);
      const ended = new Promise<void>((resolve) => (run.endWaiter = resolve));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, endWaitMs)));
      const sent = await run.transport.sendControl({ type: "end_session" }).then(
        () => true,
        (error: unknown) => {
          console.warn("[vip] sending end_session failed", error);
          return false;
        },
      );
      if (sent) await Promise.race([ended, timeout]);
      clearTimeout(timer);
      if (voiceRef.current !== run) return; // a new session started meanwhile
      await releaseVoice();
      dispatch({ type: "end_done" });
    },
    [endWaitMs, releaseVoice],
  );

  const end = useCallback(() => {
    const run = voiceRef.current;
    if (run?.ending) return; // a second click during the handshake
    const sessionId = sessionIdRef.current;
    epochRef.current += 1;
    streamRef.current?.abort();
    sessionIdRef.current = null;
    dispatch({ type: "end_requested" });
    if (run) {
      void endVoice(run);
      return;
    }
    if (!sessionId) {
      dispatch({ type: "end_done" });
      return;
    }
    // The session ends here even if the server call fails.
    void endQuietly(api, sessionId).then(() => dispatch({ type: "end_done" }));
  }, [api, releaseVoice, endVoice]);

  const newSession = useCallback(() => {
    epochRef.current += 1;
    streamRef.current?.abort();
    releaseSession();
    void releaseVoice();
    dispatch({ type: "new_session" });
  }, [releaseSession, releaseVoice]);

  const setDebug = useCallback((on: boolean) => {
    saveDebugPref(on);
    dispatch({ type: "debug_toggled", debug: on });
  }, []);

  const setSessionDebug = useCallback(
    (on: boolean) => {
      const before = stateRef.current;
      const session = before.session;
      if (!session || before.phase !== "active" || session.debug === on) return;
      if (on && !isDebugAllowed(before.health)) return;
      const epoch = epochRef.current;
      const prevPref = before.debugPref;
      /**
       * Undo the optimistic switch after a failed request, unless the session is another one by now. A failed off
       * goes back to on with the collected data cleared (it refills from the next turn). No notice when the session
       * already ended (409), since the end flow shows that.
       * @param error What failed.
       * @returns Nothing.
       */
      const revert = (error: unknown): void => {
        console.warn("[vip] switching the tutor view failed", error);
        if (epoch !== epochRef.current) return;
        saveDebugPref(prevPref);
        dispatch({ type: "debug_toggled", debug: prevPref });
        dispatch({ type: "session_debug_set", debug: !on });
        if (!(error instanceof ApiRequestError && error.code === "session_ended")) {
          dispatch({ type: "notice", message: "Could not switch the tutor view." });
        }
      };
      saveDebugPref(on);
      dispatch({ type: "debug_toggled", debug: on });
      dispatch({ type: "session_debug_set", debug: on });
      const run = voiceRef.current;
      if (run) {
        // Voice has no ack: the agent applies it from the next committed turn (ignored if its ALLOW_DEBUG is off).
        run.transport.sendControl({ type: "set_debug", debug: on }).catch(revert);
        return;
      }
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      api
        .setSessionDebug(sessionId, on)
        .then((res) => {
          if (epoch !== epochRef.current) return;
          // ALLOW_DEBUG off on the server: stay in student view whatever the health said.
          if (on && !res.debug) dispatch({ type: "session_debug_set", debug: false });
          else if (res.caseDebug) dispatch({ type: "session_debug_set", debug: true, caseDebug: res.caseDebug });
        })
        .catch(revert);
    },
    [api],
  );

  const setMode = useCallback((mode: SessionMode) => dispatch({ type: "mode_selected", mode }), []);

  const setPipeline = useCallback(
    (pipeline: VoicePipeline | null) => dispatch({ type: "pipeline_selected", pipeline }),
    [],
  );

  const toggleMic = useCallback(() => {
    const run = voiceRef.current;
    const mic = stateRef.current.voice?.mic;
    if (!run || mic === undefined || mic === "pending") return;
    // A blocked microphone is asked for again: the student may have allowed it in the browser.
    const enable = mic !== "on";
    dispatch({ type: "mic_requested" });
    // A refusal arrives as a mic event; a rejection means the room is gone: the old state stays.
    run.transport.setMicrophone(enable).catch((error: unknown) => {
      console.warn("[vip] switching the microphone failed", error);
      if (voiceRef.current !== run) return;
      const event: VoiceTransportEvent =
        mic === "blocked" ? { type: "mic", enabled: false, error: String(error) } : { type: "mic", enabled: mic === "on" };
      dispatch({ type: "voice_event", event });
    });
  }, []);

  const switchToText = useCallback(() => {
    const { phase, session } = stateRef.current;
    // Only from a running call or its error: while ending, the end flow owns the session.
    if (!session || !(phase === "connecting" || phase === "active" || phase === "error")) return;
    start(session.caseId, session.personaId, "text", undefined, session.debug, session.script);
  }, [start]);

  const retry = useCallback(() => {
    const { phase, session } = stateRef.current;
    // Same tutor flag as the failed session (a Case lab student-mode play stays student mode; #168).
    if (phase === "error" && session) start(session.caseId, session.personaId, session.mode, undefined, session.debug, session.script);
    else setLoadRequest((n) => n + 1);
  }, [start]);

  return {
    state,
    start,
    send,
    order,
    end,
    newSession,
    setDebug,
    setSessionDebug,
    setMode,
    setPipeline,
    toggleMic,
    switchToText,
    retry,
    voiceRoom,
    avatarVideo,
  };
}
