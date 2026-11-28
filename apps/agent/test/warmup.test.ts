/**
 * #83 lever 2: the cascade session warms the LLM connection when the student starts speaking. No network: the
 * warm-up is a spy.
 */
import { EventEmitter } from "node:events";
import { voice } from "@livekit/agents";
import { describe, expect, it } from "vitest";
import { wireSessionEvents } from "../src/pipelines/cascade/index.js";

describe("cascade wireSessionEvents warm-up (#83)", () => {
  it("calls ctx.warmup on user_state_changed to speaking only, after noting the turn start", () => {
    const calls: string[] = [];
    const session = Object.assign(new EventEmitter(), { agentState: "listening" });
    const agent = { noteUserTurnStarted: () => calls.push("turn") };
    const ctx = { publish: () => undefined, encounter: { end: () => undefined }, warmup: () => calls.push("warm") };
    wireSessionEvents(session as never, agent as never, ctx as never);
    const E = voice.AgentSessionEventTypes;
    session.emit(E.UserStateChanged, { newState: "speaking" });
    session.emit(E.UserStateChanged, { newState: "listening" });
    expect(calls).toEqual(["turn", "warm"]);
  });

  it("works without a warm-up (off or no live LLM)", () => {
    const calls: string[] = [];
    const session = Object.assign(new EventEmitter(), { agentState: "listening" });
    const agent = { noteUserTurnStarted: () => calls.push("turn") };
    wireSessionEvents(session as never, agent as never, { publish: () => undefined, encounter: { end: () => undefined } } as never);
    session.emit(voice.AgentSessionEventTypes.UserStateChanged, { newState: "speaking" });
    expect(calls).toEqual(["turn"]);
  });
});
