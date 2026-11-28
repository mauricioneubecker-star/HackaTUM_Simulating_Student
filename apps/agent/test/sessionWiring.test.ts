/**
 * D-CM73: the cascade session's event wiring (`wireSessionEvents`) beyond the warm-up: barge-in detection, agent
 * speaking marks, TTS metrics, assistant items reaching the commit path, false interruptions and the close reason
 * ending the Encounter. An EventEmitter stands in for the LiveKit AgentSession; no network, no LiveKit server.
 */
import { EventEmitter } from "node:events";
import { voice } from "@livekit/agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wireSessionEvents } from "../src/pipelines/cascade/index.js";

const E = voice.AgentSessionEventTypes;

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Wire a fake session to a spy agent and encounter.
 * @param agentState The session's agent state at the time of the events.
 * @returns The session, the agent spies and the encounter spy.
 */
function wired(agentState = "listening") {
  const session = Object.assign(new EventEmitter(), { agentState });
  const agent = {
    noteUserTurnStarted: vi.fn(),
    noteAgentSpeaking: vi.fn(),
    noteTtsMetrics: vi.fn(),
    onAssistantItem: vi.fn(async () => undefined),
    noteFalseInterruption: vi.fn(),
  };
  const encounter = { end: vi.fn() };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  wireSessionEvents(session as never, agent as never, { publish: () => undefined, encounter, usage: undefined } as never);
  return { session, agent, encounter, warn };
}

describe("cascade wireSessionEvents (D-CM73)", () => {
  it("a student who starts speaking while the patient speaks is a barge-in; while listening it is not", () => {
    const talking = wired("speaking");
    talking.session.emit(E.UserStateChanged, { newState: "speaking" });
    expect(talking.agent.noteUserTurnStarted).toHaveBeenCalledWith(true);
    const quiet = wired("listening");
    quiet.session.emit(E.UserStateChanged, { newState: "speaking" });
    expect(quiet.agent.noteUserTurnStarted).toHaveBeenCalledWith(false);
  });

  it("agent speaking marks the first-audio time; other agent states do not", () => {
    const { session, agent } = wired();
    session.emit(E.AgentStateChanged, { newState: "thinking", createdAt: 1 });
    session.emit(E.AgentStateChanged, { newState: "speaking", createdAt: 42 });
    expect(agent.noteAgentSpeaking).toHaveBeenCalledTimes(1);
    expect(agent.noteAgentSpeaking).toHaveBeenCalledWith(42);
  });

  it("TTS metrics feed the latency ttfb; other metrics do not", () => {
    const { session, agent } = wired();
    session.emit(E.MetricsCollected, { metrics: { type: "stt_metrics" } });
    session.emit(E.MetricsCollected, { metrics: { type: "tts_metrics", ttfbMs: 180 } });
    expect(agent.noteTtsMetrics).toHaveBeenCalledExactlyOnceWith(180);
  });

  it("only assistant messages reach the commit path (onAssistantItem); user items and other types do not", () => {
    const { session, agent } = wired();
    const assistant = { type: "message", role: "assistant", textContent: "Now and then.", interrupted: false };
    session.emit(E.ConversationItemAdded, { item: { type: "message", role: "user", textContent: "Do you smoke?" } });
    session.emit(E.ConversationItemAdded, { item: { type: "function_call", role: "assistant" } });
    session.emit(E.ConversationItemAdded, { item: assistant });
    expect(agent.onAssistantItem).toHaveBeenCalledExactlyOnceWith(assistant);
  });

  it("a failing assistant-item handler is logged, not thrown into the session", async () => {
    const { session, agent, warn } = wired();
    agent.onAssistantItem.mockRejectedValueOnce(new Error("boom"));
    session.emit(E.ConversationItemAdded, { item: { type: "message", role: "assistant", textContent: "x" } });
    await Promise.resolve();
    await Promise.resolve();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("assistant item handling failed"));
  });

  it("a false interruption (noise while the patient talks) is noted so the reply resumes", () => {
    const { session, agent } = wired("speaking");
    session.emit(E.AgentFalseInterruption, {});
    expect(agent.noteFalseInterruption).toHaveBeenCalledTimes(1);
  });

  it("the session close ends the Encounter with the mapped reason (user / error)", () => {
    const user = wired();
    user.session.emit(E.Close, { reason: "participant_disconnected", error: null });
    expect(user.encounter.end).toHaveBeenCalledExactlyOnceWith("user");
    const failed = wired();
    failed.session.emit(E.Close, { reason: "error", error: null });
    expect(failed.encounter.end).toHaveBeenCalledExactlyOnceWith("error");
  });
});
