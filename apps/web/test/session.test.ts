/** Session reducer, picker part (src/state/session.ts): idle → loadingCases → picking | error, debug toggle. */
import { describe, expect, it } from "vitest";
import { FIXTURE_CASES } from "@vip/shared/testing";
import type { HealthResponse } from "@vip/shared";
import { createInitialState, effectiveDebug, isDebugAllowed, sessionReducer } from "../src/state/session.js";

const HEALTH: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true };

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
