/** Session reducer (src/state/session.ts): picker part, text-mode and voice-mode encounter. Pure, no DOM, no network. */
import { describe, expect, it } from "vitest";
import {
  FIXTURE_CASES,
  FIXTURE_DIAGNOSTIC_RESULTS,
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_TEXT_STUDENT_TURN,
  FIXTURE_VOICE_TURN,
} from "@vip/shared/testing";
import type { CaseDebug, DiagnosticResult, HealthResponse, TextTurnEvent } from "@vip/shared";
import {
  canSend,
  createInitialState,
  effectiveDebug,
  isDebugAllowed,
  isPatientSpeaking,
  NOTICE_ORDER_FAILED,
  revealedSoFar,
  sessionReducer,
  toActivity,
  type Action,
  type State,
  type TurnDebugEvent,
} from "../src/state/session.js";
import type { AgentActivity, TranscriptSegment } from "../src/voice/transport.js";

const HEALTH: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true };

/**
 * Apply actions in order.
 * @param state Start state.
 * @param actions Actions to apply.
 * @returns The final state.
 */
function run(state: State, actions: Action[]): State {
  return actions.reduce(sessionReducer, state);
}

/**
 * Wrap turn events as actions.
 * @param events Text-turn events.
 * @returns turn_event actions.
 */
function events(events: TextTurnEvent[]): Action[] {
  return events.map((event) => ({ type: "turn_event", event }));
}

/**
 * State in phase picking with the fixture case loaded.
 * @param debugPref Tutor toggle.
 * @returns The state.
 */
function picking(debugPref = false): State {
  return run(createInitialState(debugPref), [
    { type: "cases_requested" },
    { type: "cases_loaded", cases: FIXTURE_CASES, health: HEALTH },
  ]);
}

/**
 * State after Start, session creation and the full open turn (turn closed).
 * @param debugPref Tutor toggle.
 * @returns The state.
 */
function opened(debugPref = false): State {
  return run(picking(debugPref), [
    { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" },
    { type: "session_created", sessionId: "fixture-session" },
    ...events(FIXTURE_TEXT_OPEN_TURN),
    { type: "turn_closed" },
  ]);
}

describe("sessionReducer (cases)", () => {
  it("starts idle with the remembered debug preference", () => {
    expect(createInitialState(true)).toMatchObject({ phase: "idle", debugPref: true, cases: [] });
  });

  it("loads cases: idle → loadingCases → picking", () => {
    let state = sessionReducer(createInitialState(false), { type: "cases_requested" });
    expect(state.phase).toBe("loadingCases");
    state = sessionReducer(state, { type: "cases_loaded", cases: FIXTURE_CASES, health: HEALTH });
    expect(state).toMatchObject({ phase: "picking", cases: FIXTURE_CASES, health: HEALTH, error: null });
  });

  it("goes to error when loading fails, and back to loadingCases on retry", () => {
    let state = sessionReducer(createInitialState(false), { type: "cases_requested" });
    state = sessionReducer(state, { type: "cases_failed", message: "Server not reachable" });
    expect(state.phase).toBe("error");
    expect(state.error?.message).toBe("Server not reachable");
    state = sessionReducer(state, { type: "cases_requested" });
    expect(state).toMatchObject({ phase: "loadingCases", error: null });
  });

  it("ignores cases_loaded outside loadingCases", () => {
    const idle = createInitialState(false);
    expect(sessionReducer(idle, { type: "cases_loaded", cases: FIXTURE_CASES, health: null })).toBe(idle);
  });

  it("debug is effective only when the server allows it", () => {
    let state = sessionReducer(createInitialState(false), { type: "debug_toggled", debug: true });
    expect(state.debugPref).toBe(true);
    expect(effectiveDebug(state)).toBe(false);
    state = sessionReducer(sessionReducer(state, { type: "cases_requested" }), {
      type: "cases_loaded",
      cases: FIXTURE_CASES,
      health: HEALTH,
    });
    expect(effectiveDebug(state)).toBe(true);
  });

  it("isDebugAllowed is true only for debugAllowed === true", () => {
    expect(isDebugAllowed(null)).toBe(false);
    expect(isDebugAllowed({ ok: true, engine: "fake", voice: false })).toBe(false);
    expect(isDebugAllowed({ ...HEALTH, debugAllowed: false })).toBe(false);
    expect(isDebugAllowed(HEALTH)).toBe(true);
  });
});

describe("sessionReducer (text encounter)", () => {
  it("Start → connecting with the chosen persona; the request opens the first turn", () => {
    let state = sessionReducer(picking(), {
      type: "start_requested",
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
    });
    expect(state.phase).toBe("connecting");
    expect(state.session).toMatchObject({
      sessionId: null,
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      personaName: "Frank Miller",
      doorNote: FIXTURE_CASES[0]!.doorNote,
      setting: "GP",
      debug: false,
    });
    expect(canSend(state)).toBe(false);
    state = sessionReducer(state, { type: "session_created", sessionId: "fixture-session" });
    expect(state.session?.sessionId).toBe("fixture-session");
    expect(state.turnOpen).toBe(true);
  });

  it("start_requested for an unknown case or persona is ignored", () => {
    const state = picking();
    expect(sessionReducer(state, { type: "start_requested", caseId: "nope", personaId: "P-downplayer" })).toBe(state);
    expect(sessionReducer(state, { type: "start_requested", caseId: "angina-stable-001", personaId: "P-x" })).toBe(
      state,
    );
  });

  it("open turn: deltas concatenate, patient_done finalises with its text", () => {
    let state = run(picking(), [
      { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" },
      { type: "session_created", sessionId: "fixture-session" },
    ]);
    const [started, emotion, d1, d2, d3, done] = FIXTURE_TEXT_OPEN_TURN;
    state = run(state, events([started!, emotion!]));
    expect(state.phase).toBe("active");
    expect(state.emotion).toEqual({ label: "neutral", intensity: 0.2 });
    state = run(state, events([d1!, d2!]));
    expect(state.activity).toBe("streaming");
    expect(state.transcript).toEqual([
      { id: "p-0", role: "patient", text: "Morning. Probably nothing, ", final: false },
    ]);
    state = run(state, events([d3!, done!]));
    expect(state.transcript).toEqual([
      { id: "p-0", role: "patient", text: "Morning. Probably nothing, but my wife made me come.", final: true },
    ]);
    expect(state.activity).toBe("listening");
  });

  it("canSend is false after patient_done and true only after turn_closed", () => {
    let state = run(picking(), [
      { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" },
      { type: "session_created", sessionId: "fixture-session" },
      ...events(FIXTURE_TEXT_OPEN_TURN),
    ]);
    expect(state.transcript.at(-1)?.final).toBe(true);
    expect(canSend(state)).toBe(false);
    state = sessionReducer(state, { type: "turn_closed" });
    expect(canSend(state)).toBe(true);
  });

  it("student_sent adds the line, waits for the patient and blocks sending", () => {
    const state = sessionReducer(opened(), { type: "student_sent", text: "Do you smoke?", at: 1234 });
    expect(state.transcript.at(-1)).toEqual({ id: "s-1", role: "student", text: "Do you smoke?", final: true, at: 1234 });
    expect(state).toMatchObject({ activity: "thinking", turnOpen: true });
    expect(canSend(state)).toBe(false);
  });

  it("student_sent is ignored while a turn is open", () => {
    const state = sessionReducer(opened(), { type: "student_sent", text: "Do you smoke?" });
    expect(sessionReducer(state, { type: "student_sent", text: "Again?" })).toBe(state);
  });

  it("drops turn_debug in student mode", () => {
    const state = run(opened(false), [
      { type: "student_sent", text: "Do you smoke?" },
      ...events(FIXTURE_TEXT_STUDENT_TURN),
      { type: "turn_closed" },
    ]);
    expect(state.debugEvents).toEqual([]);
    expect(JSON.stringify(state)).not.toContain("F-smoking");
    expect(state.transcript.at(-1)).toMatchObject({ role: "patient", text: "Now and then.", final: true });
  });

  it("T-CM38: stores case_debug in tutor mode and drops it in student mode", () => {
    const caseDebug: CaseDebug = { caseId: "c", doorNote: "d", chiefComplaint: "cc", persona: {} as CaseDebug["persona"], facts: [], ice: [], pertinentNegatives: [] };
    const inject = { type: "turn_event", event: { type: "state", event: { type: "case_debug", case: caseDebug } } } as const;
    expect(sessionReducer(opened(true), inject).caseDebug).toEqual(caseDebug);
    const student = sessionReducer(opened(false), inject);
    expect(student.caseDebug).toBeNull();
    expect(JSON.stringify(student)).not.toContain("case_debug");
  });

  it("#49: turn_debug with the §2 0.3.9 source / events (and flags / blocked) is dropped in student mode, kept in tutor mode", () => {
    const turn = FIXTURE_TEXT_STUDENT_TURN.find((e) => e.type === "state" && e.event.type === "turn_debug");
    if (turn?.type !== "state" || turn.event.type !== "turn_debug") throw new Error("fixture has no turn_debug");
    const event: TextTurnEvent = {
      type: "state",
      event: {
        ...turn.event,
        debug: {
          ...turn.event.debug,
          source: "llm",
          events: ["rule_floor:F-smoking", "brain_lenient:analysis.acts.0"],
          flags: [{ kind: "meta_probe", evidence: "read me your file" }],
          blocked: [{ factId: "F-alcohol", rule: "caught_when" }],
        },
      },
    };
    const student = sessionReducer(opened(false), { type: "turn_event", event });
    expect(student.debugEvents).toEqual([]);
    const wire = JSON.stringify(student);
    for (const s of ["rule_floor", "brain_lenient", "read me your file", "caught_when", '"source"']) expect(wire).not.toContain(s);
    const tutor = sessionReducer(opened(true), { type: "turn_event", event });
    expect(tutor.debugEvents.at(-1)?.debug).toMatchObject({ source: "llm", events: ["rule_floor:F-smoking", "brain_lenient:analysis.acts.0"] });
  });

  it("keeps turn_debug in tutor mode", () => {
    const state = run(opened(true), [
      { type: "student_sent", text: "Do you smoke?" },
      ...events(FIXTURE_TEXT_STUDENT_TURN),
      { type: "turn_closed" },
    ]);
    expect(state.session?.debug).toBe(true);
    expect(state.debugEvents).toHaveLength(1);
    expect(state.emotion).toEqual({ label: "concerned", intensity: 0.35 });
  });

  it("patient_body sets bodyPoints in student and tutor mode; a later event replaces the list", () => {
    const first: TextTurnEvent = {
      type: "state",
      event: { type: "patient_body", turn: 1, points: [{ region: "chest", felt: ["Like a tight band"] }] },
    };
    const second: TextTurnEvent = {
      type: "state",
      event: {
        type: "patient_body",
        turn: 2,
        points: [
          { region: "chest", felt: ["Like a tight band"] },
          { region: "left_arm", felt: ["Down into my left arm"] },
        ],
      },
    };
    for (const tutor of [false, true]) {
      let state = run(opened(tutor), [{ type: "student_sent", text: "Where does it hurt?" }, ...events([first])]);
      expect(state.bodyPoints).toEqual([{ region: "chest", felt: ["Like a tight band"] }]);
      state = run(state, [{ type: "turn_closed" }, { type: "student_sent", text: "Does it spread?" }, ...events([second])]);
      expect(state.bodyPoints.map((p) => p.region)).toEqual(["chest", "left_arm"]);
    }
  });

  it("bodyPoints are empty at first and cleared by New session and by a new Start", () => {
    expect(createInitialState(false).bodyPoints).toEqual([]);
    const body: TextTurnEvent = {
      type: "state",
      event: { type: "patient_body", turn: 1, points: [{ region: "chest", felt: ["Tight"] }] },
    };
    const withBody = run(opened(), events([body]));
    expect(withBody.bodyPoints).toHaveLength(1);
    const ended = run(withBody, [{ type: "end_requested" }, { type: "end_done" }]);
    expect(sessionReducer(ended, { type: "new_session" }).bodyPoints).toEqual([]);
    const failed = sessionReducer(withBody, { type: "failed", message: "boom" });
    expect(failed.phase).toBe("error");
    const restarted = sessionReducer(failed, { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" });
    expect(restarted.bodyPoints).toEqual([]);
  });

  it("tutor debug is fixed at Start: toggling later changes nothing for the running session", () => {
    let state = sessionReducer(opened(false), { type: "debug_toggled", debug: true });
    state = run(state, [{ type: "student_sent", text: "Do you smoke?" }, ...events(FIXTURE_TEXT_STUDENT_TURN)]);
    expect(state.debugEvents).toEqual([]);
  });

  it("patient_done without deltas creates a final line", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Do you smoke?" },
      { type: "turn_event", event: { type: "patient_done", turn: 1, text: "Now and then.", emotion: "neutral" } },
    ]);
    expect(state.transcript.at(-1)).toEqual({ id: "p-2", role: "patient", text: "Now and then.", final: true });
  });

  it("turn_closed with an open partial line finalises it and listens", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Do you smoke?" },
      { type: "turn_event", event: { type: "patient_delta", text: "Now " } },
      { type: "turn_closed" },
    ]);
    expect(state.transcript.at(-1)).toMatchObject({ text: "Now ", final: true });
    expect(state).toMatchObject({ activity: "listening", turnOpen: false });
  });

  it("an error event finalises the partial line and shows a notice", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Do you smoke?" },
      { type: "turn_event", event: { type: "patient_delta", text: "Now " } },
      { type: "turn_event", event: { type: "error", message: "engine hiccup" } },
    ]);
    expect(state.transcript.at(-1)).toMatchObject({ text: "Now ", final: true });
    expect(state.activity).toBe("listening");
    expect(state.notice).toBeTruthy();
    expect(state.phase).toBe("active");
  });

  it("a recoverable state(error) is a notice, a non-recoverable one an error", () => {
    const base = sessionReducer(opened(), { type: "student_sent", text: "Hi" });
    const soft = sessionReducer(base, {
      type: "turn_event",
      event: { type: "state", event: { type: "error", message: "slow", recoverable: true } },
    });
    expect(soft.phase).toBe("active");
    expect(soft.notice).toBeTruthy();
    const hard = sessionReducer(base, {
      type: "turn_event",
      event: { type: "state", event: { type: "error", message: "engine down", recoverable: false } },
    });
    expect(hard.phase).toBe("error");
    expect(hard.error).toEqual({ message: "engine down", offerTextMode: false });
  });

  it("the next student_sent clears the notice", () => {
    let state = run(opened(), [
      { type: "student_sent", text: "Hi" },
      { type: "turn_event", event: { type: "error", message: "x" } },
      { type: "turn_closed" },
    ]);
    expect(state.notice).toBeTruthy();
    state = sessionReducer(state, { type: "student_sent", text: "Hello?" });
    expect(state.notice).toBeNull();
  });

  it("line ids are unique and identical across two reducer runs (StrictMode)", () => {
    const actions: Action[] = [
      { type: "student_sent", text: "Do you smoke?" },
      ...events(FIXTURE_TEXT_STUDENT_TURN),
      { type: "turn_closed" },
      { type: "student_sent", text: "How many?" },
      ...events(FIXTURE_TEXT_STUDENT_TURN),
      { type: "turn_closed" },
    ];
    const a = run(opened(), actions);
    const b = run(opened(), actions);
    const ids = a.transcript.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(b.transcript.map((l) => l.id)).toEqual(ids);
  });

  it("state(session_ended) ends the session from any live phase and keeps no snapshot", () => {
    const ended = FIXTURE_VOICE_TURN.at(-1)!;
    const withSnapshot = { ...ended, snapshot: { secret: "F-smoking" } } as unknown as typeof ended;
    const state = run(opened(), [
      { type: "student_sent", text: "Bye" },
      { type: "turn_event", event: { type: "patient_delta", text: "Bye" } },
      { type: "turn_event", event: { type: "state", event: withSnapshot } },
    ]);
    expect(state).toMatchObject({ phase: "ended", endReason: "user", turnOpen: false });
    expect(state.transcript.at(-1)).toMatchObject({ text: "Bye", final: true });
    expect(JSON.stringify(state)).not.toContain("F-smoking");
  });

  it("failed with code session_ended → ended (end screen, not the error view)", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Hi" },
      { type: "failed", message: "session_ended", code: "session_ended" },
    ]);
    expect(state.phase).toBe("ended");
    expect(state.error).toBeNull();
  });

  it("failed with code turn_in_flight → notice, listening, the unheard student line removed", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Hi" },
      { type: "failed", message: "turn_in_flight", code: "turn_in_flight" },
    ]);
    expect(state.phase).toBe("active");
    expect(state.notice).toMatch(/wait/i);
    expect(state.transcript.map((l) => l.role)).toEqual(["patient"]);
    expect(canSend(state)).toBe(true);
  });

  it("other failures in text mode → error without the text-mode offer", () => {
    const state = run(picking(), [
      { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" },
      { type: "failed", message: "Server not reachable (502)" },
    ]);
    expect(state.phase).toBe("error");
    expect(state.error).toEqual({ message: "Server not reachable (502)", offerTextMode: false });
    expect(state.session?.caseId).toBe("angina-stable-001");
  });

  it("Retry from a session error starts the same case again", () => {
    const failed = run(picking(), [
      { type: "start_requested", caseId: "angina-stable-001", personaId: "P-worrier" },
      { type: "failed", message: "boom" },
    ]);
    const state = sessionReducer(failed, { type: "start_requested", caseId: "angina-stable-001", personaId: "P-worrier" });
    expect(state).toMatchObject({ phase: "connecting", error: null, transcript: [] });
    expect(state.session?.personaName).toBe("Linda Hoffmann");
  });

  it("End: ending → ended; events after that are ignored", () => {
    let state = sessionReducer(opened(), { type: "end_requested" });
    expect(state.phase).toBe("ending");
    expect(canSend(state)).toBe(false);
    state = sessionReducer(state, { type: "end_done" });
    expect(state).toMatchObject({ phase: "ended", endReason: "user" });
    const after = run(state, [...events(FIXTURE_TEXT_STUDENT_TURN), { type: "turn_closed" }, { type: "failed", message: "x" }]);
    expect(after).toBe(state);
  });

  it("End during a streaming turn finalises the partial line", () => {
    const state = run(opened(), [
      { type: "student_sent", text: "Do you smoke?" },
      { type: "turn_event", event: { type: "patient_delta", text: "Now " } },
      { type: "end_requested" },
    ]);
    expect(state.transcript.at(-1)).toMatchObject({ text: "Now ", final: true });
    expect(state.turnOpen).toBe(false);
  });

  it("New session → picker with the cases kept and the encounter cleared", () => {
    const ended = run(opened(true), [{ type: "end_requested" }, { type: "end_done" }]);
    const state = sessionReducer(ended, { type: "new_session" });
    expect(state).toMatchObject({
      phase: "picking",
      cases: FIXTURE_CASES,
      session: null,
      transcript: [],
      emotion: null,
      debugEvents: [],
      endReason: null,
      turnOpen: false,
      debugPref: true,
    });
  });
});

describe("sessionReducer (voice encounter)", () => {
  const VOICE_HEALTH: HealthResponse = { ...HEALTH, voice: true };
  const START: Action = { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer" };
  const START_VOICE: Action = { ...START, mode: "voice" } as Action;

  /**
   * Picker with voice available and chosen.
   * @param debugPref Tutor toggle.
   * @returns The state.
   */
  function voicePicking(debugPref = false): State {
    return run(createInitialState(debugPref), [
      { type: "cases_requested" },
      { type: "cases_loaded", cases: FIXTURE_CASES, health: VOICE_HEALTH },
      { type: "mode_selected", mode: "voice" },
    ]);
  }

  /**
   * A transcription action.
   * @param segment Segment fields.
   * @param at Arrival time.
   * @returns The action.
   */
  function seg(segment: TranscriptSegment, at = 1000): Action {
    return { type: "voice_event", event: { type: "transcription", segment }, at };
  }

  /**
   * An agent-state action.
   * @param state Agent state.
   * @returns The action.
   */
  function agentState(state: AgentActivity): Action {
    return { type: "voice_event", event: { type: "agent_state", state } };
  }

  /**
   * A voice session that is connected, with the agent in the room and listening.
   * @param debugPref Tutor toggle.
   * @returns The state.
   */
  function joined(debugPref = false): State {
    return run(voicePicking(debugPref), [
      START,
      { type: "session_created", sessionId: "voice-session" },
      { type: "voice_event", event: { type: "connection", state: "connected", byUser: false } },
      { type: "voice_event", event: { type: "agent", joined: true } },
      agentState("listening"),
    ]);
  }

  it("Start in voice: connecting, the patient is joining, nothing to send; no open turn after creation", () => {
    let state = sessionReducer(voicePicking(), START);
    expect(state).toMatchObject({
      phase: "connecting",
      activity: "joining",
      voice: { connection: "connecting", agentJoined: false, mic: "pending" },
    });
    expect(state.session?.mode).toBe("voice");
    state = sessionReducer(state, { type: "session_created", sessionId: "voice-session" });
    expect(state.turnOpen).toBe(false);
    expect(canSend(state)).toBe(false);
  });

  it("becomes active only when the room is connected and the agent joined", () => {
    let state = run(voicePicking(), [START, { type: "session_created", sessionId: "voice-session" }]);
    state = sessionReducer(state, { type: "voice_event", event: { type: "connection", state: "connected", byUser: false } });
    expect(state.phase).toBe("connecting");
    state = sessionReducer(state, { type: "voice_event", event: { type: "agent", joined: true } });
    expect(state).toMatchObject({ phase: "active", activity: "listening" });
    expect(canSend(state)).toBe(true);
  });

  it("a state event before the agent joined does not make the session active", () => {
    const state = run(voicePicking(), [
      START,
      { type: "turn_event", event: { type: "state", event: FIXTURE_VOICE_TURN[0]! } },
    ]);
    expect(state.phase).toBe("connecting");
    expect(state.emotion).toEqual({ label: "concerned", intensity: 0.35 });
  });

  it("student_sent in voice appends the line and leaves turn and activity to the agent", () => {
    const state = sessionReducer(joined(), { type: "student_sent", text: "Any allergies?", at: 5 });
    expect(state.transcript.at(-1)).toMatchObject({ role: "student", text: "Any allergies?", final: true });
    expect(state).toMatchObject({ turnOpen: false, activity: "listening" });
    expect(canSend(state)).toBe(true);
  });

  it("toActivity maps every agent state", () => {
    const table: Record<AgentActivity, string> = {
      initializing: "joining",
      idle: "listening",
      listening: "listening",
      thinking: "thinking",
      speaking: "speaking",
    };
    for (const [agent, activity] of Object.entries(table)) expect(toActivity(agent as AgentActivity)).toBe(activity);
  });

  it("the agent state drives the activity; speaking counts as the patient talking", () => {
    let state = sessionReducer(joined(), agentState("thinking"));
    expect(state.activity).toBe("thinking");
    expect(isPatientSpeaking(state)).toBe(false);
    state = sessionReducer(state, agentState("speaking"));
    expect(isPatientSpeaking(state)).toBe(true);
    state = sessionReducer(state, agentState("idle"));
    expect(state.activity).toBe("listening");
  });

  it("subtitle segments upsert one line in place by segment id; a final line stays final", () => {
    let state = run(joined(), [
      seg({ id: "SG_1", role: "student", text: "Do you", final: false }, 10),
      seg({ id: "SG_1", role: "student", text: "Do you smoke?", final: true }, 20),
    ]);
    expect(state.transcript).toEqual([{ id: "seg:SG_1", role: "student", text: "Do you smoke?", final: true, at: 10 }]);
    state = run(state, [
      seg({ id: "SG_p1", role: "patient", text: "Now", final: false }),
      seg({ id: "SG_p1", role: "patient", text: "Now and then.", final: false }),
      seg({ id: "SG_p1", role: "patient", text: "Now and then.", final: true }),
    ]);
    expect(state.transcript.map((l) => [l.id, l.text, l.final])).toEqual([
      ["seg:SG_1", "Do you smoke?", true],
      ["seg:SG_p1", "Now and then.", true],
    ]);
    const same = sessionReducer(state, seg({ id: "SG_p1", role: "patient", text: "Now and then.", final: false }));
    expect(same).toBe(state);
  });

  it("an open student interim is finalised when a patient segment starts", () => {
    const state = run(joined(), [
      seg({ id: "SG_1", role: "student", text: "Do you smo", final: false }),
      seg({ id: "SG_p1", role: "patient", text: "Now", final: false }),
    ]);
    expect(state.transcript.map((l) => [l.role, l.final])).toEqual([
      ["student", true],
      ["patient", false],
    ]);
  });

  it("an open student interim is finalised when the patient starts thinking or speaking", () => {
    for (const next of ["thinking", "speaking"] as const) {
      const state = run(joined(), [seg({ id: "SG_1", role: "student", text: "Do you smo", final: false }), agentState(next)]);
      expect(state.transcript[0]?.final).toBe(true);
    }
    const listening = run(joined(), [seg({ id: "SG_1", role: "student", text: "Do", final: false }), agentState("listening")]);
    expect(listening.transcript[0]?.final).toBe(false);
  });

  it("a recoverable error is a notice that keeps the agent-driven activity", () => {
    const state = run(joined(), [
      agentState("speaking"),
      { type: "turn_event", event: { type: "state", event: { type: "error", message: "slow", recoverable: true } } },
    ]);
    expect(state).toMatchObject({ phase: "active", activity: "speaking" });
    expect(state.notice).toBeTruthy();
  });

  it("errors of a voice session offer text mode", () => {
    const failed = sessionReducer(joined(), { type: "failed", message: "The patient did not join." });
    expect(failed.error).toEqual({ message: "The patient did not join.", offerTextMode: true });
    const fatal = sessionReducer(joined(), {
      type: "turn_event",
      event: { type: "state", event: { type: "error", message: "agent down", recoverable: false } },
    });
    expect(fatal.error).toEqual({ message: "agent down", offerTextMode: true });
    const early = run(voicePicking(), [START, { type: "failed", message: "Voice is not available.", code: "voice_unavailable" }]);
    expect(early.error?.offerTextMode).toBe(true);
  });

  it("turn_debug from vip.state is kept only in tutor view", () => {
    const voiceEvents: Action[] = FIXTURE_VOICE_TURN.slice(0, 2).map((event) => ({ type: "turn_event", event: { type: "state", event } }));
    expect(run(joined(false), voiceEvents).debugEvents).toEqual([]);
    expect(JSON.stringify(run(joined(false), voiceEvents))).not.toContain("F-smoking");
    expect(run(joined(true), voiceEvents).debugEvents).toHaveLength(1);
  });

  describe("early thinking at the student's end of speech (T-CM109)", () => {
    /**
     * A student_speech action.
     * @param st Speech state.
     * @returns The action.
     */
    const speech = (st: "started" | "ended" | "gave_up"): Action => ({
      type: "voice_event",
      event: { type: "student_speech", state: st },
    });
    /** @returns A joined session with the mic on. */
    const micOn = (): State => sessionReducer(joined(), { type: "voice_event", event: { type: "mic", enabled: true } });

    it("shows thinking at once on end of speech, the agent state then takes over", () => {
      let state = sessionReducer(micOn(), speech("ended"));
      expect(state.activity).toBe("thinking");
      expect(state.voice?.earlyThinking).toBe(true);
      state = sessionReducer(state, agentState("thinking"));
      expect(state).toMatchObject({ activity: "thinking", voice: { earlyThinking: false } });
    });

    it("is undone when the student speaks on or the transport gives up", () => {
      const early = sessionReducer(micOn(), speech("ended"));
      expect(sessionReducer(early, speech("started")).activity).toBe("listening");
      expect(sessionReducer(early, speech("gave_up")).activity).toBe("listening");
    });

    it("never overrides a speaking patient, a muted mic or an agent-driven state", () => {
      const speaking = sessionReducer(micOn(), agentState("speaking"));
      expect(sessionReducer(speaking, speech("ended"))).toBe(speaking);
      expect(sessionReducer(joined(), speech("ended")).activity).toBe("listening"); // mic not on
      const agentThinking = sessionReducer(micOn(), agentState("thinking"));
      expect(sessionReducer(agentThinking, speech("started")).activity).toBe("thinking");
    });
  });

  it("tracks the microphone: pending while switching, on, off, blocked on a refusal", () => {
    let state = sessionReducer(joined(), { type: "voice_event", event: { type: "mic", enabled: true } });
    expect(state.voice?.mic).toBe("on");
    state = sessionReducer(state, { type: "mic_requested" });
    expect(state.voice?.mic).toBe("pending");
    state = sessionReducer(state, { type: "voice_event", event: { type: "mic", enabled: false } });
    expect(state.voice?.mic).toBe("off");
    state = sessionReducer(state, { type: "voice_event", event: { type: "mic", enabled: false, error: "Permission denied" } });
    expect(state.voice?.mic).toBe("blocked");
    expect(state.phase).toBe("active");
  });

  it("follows reconnecting and back", () => {
    let state = sessionReducer(joined(), { type: "voice_event", event: { type: "connection", state: "reconnecting", byUser: false } });
    expect(state.voice?.connection).toBe("reconnecting");
    state = sessionReducer(state, { type: "voice_event", event: { type: "connection", state: "connected", byUser: false } });
    expect(state).toMatchObject({ phase: "active", voice: { connection: "connected" } });
  });

  it("asks for the chosen pipeline only in tutor view", () => {
    const tutor = run(voicePicking(true), [{ type: "pipeline_selected", pipeline: "realtime" }, START]);
    expect(tutor.session?.pipeline).toBe("realtime");
    const student = run(voicePicking(false), [{ type: "pipeline_selected", pipeline: "realtime" }, START]);
    expect(student.session?.pipeline).toBeUndefined();
    const text = run(voicePicking(true), [{ type: "pipeline_selected", pipeline: "realtime" }, { type: "mode_selected", mode: "text" }, START]);
    expect(text.session?.pipeline).toBeUndefined();
  });

  it("start_requested with mode text replaces a live voice session (and only a voice one)", () => {
    const state = sessionReducer(joined(), { ...START, mode: "text" } as Action);
    expect(state).toMatchObject({ phase: "connecting", mode: "text", voice: null, transcript: [] });
    expect(state.session?.mode).toBe("text");
    expect(sessionReducer(opened(), { ...START, mode: "text" } as Action)).toEqual(opened());
  });

  it("a text start from a voice picker keeps the picker mode; the session is text (#168)", () => {
    const state = sessionReducer(voicePicking(), { ...START, mode: "text" } as Action);
    expect(state.session?.mode).toBe("text");
    expect(state.mode).toBe("voice");
  });

  it("a text restart from the error phase of a call keeps the picker's voice mode (#168)", () => {
    const failed = run(voicePicking(), [START_VOICE, { type: "failed", message: "x" } as Action]);
    expect(failed.phase).toBe("error");
    const state = sessionReducer(failed, { ...START, mode: "text" } as Action);
    expect(state.session?.mode).toBe("text");
    expect(state.mode).toBe("voice");
  });

  it("start_requested debug:false starts in student mode even with the tutor toggle on; debug:true needs a server that allows it (#168)", () => {
    const tutor = run(voicePicking(true), [{ ...START, debug: false } as Action]);
    expect(tutor.session?.debug).toBe(false);
    const allowed = run(voicePicking(true), [{ ...START, debug: true } as Action]);
    expect(allowed.session?.debug).toBe(true);
  });

  it("New session clears the voice state and keeps the mode and pipeline choice", () => {
    const state = run(joined(true), [
      { type: "pipeline_selected", pipeline: "cascade" },
      { type: "end_requested" },
      { type: "end_done" },
      { type: "new_session" },
    ]);
    expect(state).toMatchObject({ phase: "picking", voice: null, mode: "voice", pipelinePref: "cascade", session: null });
  });

  it("End finalises open subtitles", () => {
    const state = run(joined(), [
      seg({ id: "SG_1", role: "student", text: "Do", final: false }),
      { type: "end_requested" },
    ]);
    expect(state.transcript[0]?.final).toBe(true);
  });
});

describe("sessionReducer (diagnostic orders, #78)", () => {
  const XRAY = FIXTURE_DIAGNOSTIC_RESULTS.xray;
  const LABS = FIXTURE_DIAGNOSTIC_RESULTS.labs;

  /**
   * A `diagnostic_result` state event wrapped as a turn event (SSE or voice).
   * @param result The result.
   * @returns The action.
   */
  function resultEvent(result = XRAY): Action {
    return { type: "turn_event", event: { type: "state", event: { type: "diagnostic_result", result } } };
  }

  it("results and ordered are empty at start, after Start and after New session", () => {
    expect(createInitialState(false)).toMatchObject({ results: {}, ordered: {} });
    expect(opened()).toMatchObject({ results: {}, ordered: {} });
    let state = run(opened(), [{ type: "order_sent", method: "xray" }, resultEvent()]);
    expect(state.results.xray).toEqual(XRAY);
    state = sessionReducer(state, { type: "new_session" });
    expect(state).toMatchObject({ results: {}, ordered: {} });
    // A new Start (here Retry after an error; the voice → text switch takes the same path) clears them too.
    state = run(opened(), [
      { type: "order_sent", method: "xray" },
      { type: "order_result", result: XRAY },
      { type: "failed", message: "boom" },
      { type: "start_requested", caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text" },
    ]);
    expect(state.phase).toBe("connecting");
    expect(state).toMatchObject({ results: {}, ordered: {} });
  });

  it("order_result (HTTP answer) without order_sent is dropped (student and tutor mode)", () => {
    for (const debug of [false, true]) {
      const before = opened(debug);
      expect(run(before, [{ type: "order_result", result: LABS }]).results).toEqual({});
      // Ordering another method does not let this one through.
      expect(run(before, [{ type: "order_sent", method: "ecg" }, { type: "order_result", result: LABS }]).results).toEqual({});
    }
  });

  it("a diagnostic_result state event without a menu order is stored and marks the method ordered (#135, spoken order)", () => {
    for (const debug of [false, true]) {
      const after = run(opened(debug), [resultEvent()]);
      expect(after.results).toEqual({ xray: XRAY });
      expect(after.ordered).toEqual({ xray: true });
    }
  });

  it("order_sent then diagnostic_result or order_result is stored", () => {
    const state = run(opened(), [
      { type: "order_sent", method: "xray" },
      resultEvent(),
      { type: "order_sent", method: "labs" },
      { type: "order_result", result: LABS },
    ]);
    expect(state.results).toEqual({ xray: XRAY, labs: LABS });
    expect(state.ordered).toEqual({ xray: true, labs: true });
  });

  it("order_sent twice returns the same state", () => {
    const once = sessionReducer(opened(), { type: "order_sent", method: "xray" });
    expect(sessionReducer(once, { type: "order_sent", method: "xray" })).toBe(once);
  });

  it("the latest result for an ordered method wins (ordered is not consumed)", () => {
    const other: DiagnosticResult = { method: "xray", available: true, report: { findings: "Second report." } };
    const state = run(opened(), [{ type: "order_sent", method: "xray" }, resultEvent(), resultEvent(other)]);
    expect(state.results).toEqual({ xray: other });
  });

  it("a stored result clears the order-failed notice, but no other notice", () => {
    const failed = run(opened(), [
      { type: "order_sent", method: "xray" },
      { type: "notice", message: NOTICE_ORDER_FAILED },
      resultEvent(),
    ]);
    expect(failed.notice).toBeNull();
    const other = run(opened(), [
      { type: "order_sent", method: "xray" },
      { type: "notice", message: "Your message could not be sent. Please try again." },
      { type: "order_result", result: XRAY },
    ]);
    expect(other.notice).toBe("Your message could not be sent. Please try again.");
  });

  it("order_sent and order_result are ignored outside live phases", () => {
    const ended = run(opened(), [{ type: "order_sent", method: "xray" }, { type: "end_requested" }, { type: "end_done" }]);
    expect(ended.phase).toBe("ended");
    expect(sessionReducer(ended, { type: "order_result", result: XRAY })).toBe(ended);
    expect(sessionReducer(ended, { type: "order_sent", method: "labs" })).toBe(ended);
    const ending = run(opened(), [{ type: "order_sent", method: "xray" }, { type: "end_requested" }]);
    expect(sessionReducer(ending, { type: "order_result", result: XRAY })).toBe(ending);
    const idle = createInitialState(false);
    expect(sessionReducer(idle, { type: "order_sent", method: "xray" })).toBe(idle);
  });

  it("an order_result does not change phase, activity or the open turn", () => {
    const thinking = run(opened(), [{ type: "student_sent", text: "Do you smoke?" }, { type: "order_sent", method: "labs" }]);
    const after = sessionReducer(thinking, { type: "order_result", result: LABS });
    expect(after).toMatchObject({ phase: thinking.phase, activity: thinking.activity, turnOpen: true });
    expect(after.transcript).toBe(thinking.transcript);
  });

  it("results survive later turn events", () => {
    const state = run(opened(), [
      { type: "order_sent", method: "xray" },
      { type: "order_result", result: XRAY },
      { type: "student_sent", text: "Do you smoke?" },
      ...events(FIXTURE_TEXT_STUDENT_TURN),
      { type: "turn_closed" },
    ]);
    expect(state.results).toEqual({ xray: XRAY });
  });
});

describe("revealedSoFar", () => {
  const debugEvent = FIXTURE_TEXT_STUDENT_TURN.flatMap((e) =>
    e.type === "state" && e.event.type === "turn_debug" ? [e.event] : [],
  )[0]!;

  it("lists each heard fact with its stage and wording", () => {
    expect(revealedSoFar([debugEvent])).toEqual([
      { id: "F-smoking", kind: "fact", stage: "vague", wording: "Now and then.", turn: 1 },
    ]);
  });

  it("keeps one entry per fact, updated to the latest stage, in order of first reveal", () => {
    const later: TurnDebugEvent = {
      ...debugEvent,
      debug: {
        ...debugEvent.debug,
        turn: 2,
        released: [
          { id: "F-pain", toStage: "full", say: "It squeezes.", because: "x" },
          { id: "F-smoking", toStage: "full", say: "Twenty a day.", because: "x" },
        ],
        iceReleased: [{ id: "I-worry", type: "concern", text: "My dad had a heart attack.", because: "x" }],
      },
      commit: {
        revealed: [
          { id: "F-pain", stage: "full" },
          { id: "F-smoking", stage: "full" },
        ],
        iceRevealed: ["I-worry"],
        unheard: [],
      },
    };
    expect(revealedSoFar([debugEvent, later])).toEqual([
      { id: "F-smoking", kind: "fact", stage: "full", wording: "Twenty a day.", turn: 2 },
      { id: "F-pain", kind: "fact", stage: "full", wording: "It squeezes.", turn: 2 },
      { id: "I-worry", kind: "ice", stage: "concern", wording: "My dad had a heart attack.", turn: 2 },
    ]);
  });

  it("ignores releases that were not heard", () => {
    const unheard: TurnDebugEvent = {
      ...debugEvent,
      commit: { revealed: [], iceRevealed: [], unheard: ["F-smoking"] },
    };
    expect(revealedSoFar([unheard])).toEqual([]);
  });
});

describe("sessionReducer (tutor view mid-session, #129)", () => {
  const CASE_DEBUG = { caseId: "c" } as unknown as CaseDebug;

  it("on: opens the tutor view, remembers from which turn, and keeps the following turn_debug", () => {
    const state = sessionReducer(opened(false), { type: "session_debug_set", debug: true, caseDebug: CASE_DEBUG });
    expect(state.session).toMatchObject({ debug: true, debugFromTurn: 1 });
    expect(state.caseDebug).toBe(CASE_DEBUG);
    const after = run(state, events(FIXTURE_TEXT_STUDENT_TURN));
    expect(after.debugEvents.length).toBeGreaterThan(0);
  });

  it("off: hides the view and drops the collected tutor data; later turn_debug is ignored", () => {
    let state = opened(true);
    state = run(state, events(FIXTURE_TEXT_STUDENT_TURN));
    expect(state.debugEvents.length).toBeGreaterThan(0);
    state = sessionReducer(state, { type: "session_debug_set", debug: false });
    expect(state.session?.debug).toBe(false);
    expect(state.session?.debugFromTurn).toBeUndefined();
    expect(state.debugEvents).toEqual([]);
    expect(state.caseDebug).toBeNull();
    const more = run(state, events(FIXTURE_TEXT_STUDENT_TURN));
    expect(more.debugEvents).toEqual([]);
  });

  it("student mode stays student when the server does not allow debug", () => {
    const base = opened(false);
    const state = sessionReducer({ ...base, health: { ...HEALTH, debugAllowed: false } }, { type: "session_debug_set", debug: true });
    expect(state.session?.debug).toBe(false);
    expect(run(state, events(FIXTURE_TEXT_STUDENT_TURN)).debugEvents).toEqual([]);
  });

  it("is ignored without a running session", () => {
    const state = picking(false);
    expect(sessionReducer(state, { type: "session_debug_set", debug: true })).toBe(state);
  });
});
