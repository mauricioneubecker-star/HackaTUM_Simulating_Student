/**
 * RealtimePatientAgent harness (pipeline A): the hook mapping against a stub session. `generateReply` is the seam the
 * realtime model sits behind, so asserting its arguments is the prompt snapshot. No LiveKit room, no network.
 */
import { EventEmitter } from "node:events";
import { voice } from "@livekit/agents";
import { describe, expect, it } from "vitest";
import { RealtimePatientAgent, wireSessionEvents } from "../../../src/pipelines/realtime/index.js";
import { TranscriptInbox } from "../../../src/pipelines/realtime/TranscriptInbox.js";
import { stubEncounter, tick } from "./harness.js";

const T0 = 1_764_300_000_000;

/**
 * Build an agent whose `session` is a stub recording `generateReply` calls.
 * @param opts Stub encounter options and the transcript timeout.
 * @returns Agent, recorded generateReply arguments, published events, harness.
 */
function setup(opts: { transcriptTimeoutMs?: number; dropPrompt?: boolean } = {}) {
  const h = stubEncounter(opts.dropPrompt ? { dropPrompt: true } : {});
  const replies: unknown[] = [];
  const published: unknown[] = [];
  const agent = new RealtimePatientAgent({
    encounter: h.encounter,
    publish: (e) => published.push(e),
    log: () => {},
    now: () => T0 + 3000,
    transcriptTimeoutMs: opts.transcriptTimeoutMs ?? 200,
  });
  Object.defineProperty(agent, "session", { get: () => ({ generateReply: (o: unknown) => replies.push(o), agentState: "listening" }) });
  return { agent, h, replies, published };
}

/**
 * Run the user-turn hook and return what it threw.
 * @param agent The agent.
 * @returns The thrown value (the hook never resolves normally).
 */
async function runHook(agent: RealtimePatientAgent): Promise<unknown> {
  try {
    await agent.onUserTurnCompleted({} as never, {} as never);
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("RealtimePatientAgent", () => {
  it("has empty session instructions (the plugin would prepend them to every per-turn instruction)", () => {
    expect(setup().agent.instructions).toBe("");
  });

  it("spoken turn: waits for the realtime transcript, runs the engine, speaks speakerPrompt only, stops LiveKit's own reply", async () => {
    const { agent, h, replies } = setup();
    agent.noteUserState("listening", false, T0 + 2000);
    const hook = runHook(agent);
    await tick(5);
    agent.noteTranscript("Do you smoke?", T0 + 2900);
    const thrown = await hook;
    expect(thrown).toBeInstanceOf(voice.StopResponse);
    // prompt snapshot: exactly one generateReply whose only option is the engine's prompt
    expect(replies).toEqual([{ instructions: "Say exactly: Now and then." }]);
    expect(h.calls[0]).toMatchObject({ kind: "turn", text: "Do you smoke?", t0: T0 + 2000 });
    agent.noteAgentSpeaking(T0 + 3400);
    await agent.onAssistantItem({ textContent: "Now and then.", interrupted: false });
    expect(h.commits[0]?.extra.latency).toEqual({ marks: { eou: 1000, transcriptFinal: 900, firstAudio: 1400 } });
  });

  it("a transcript that arrived before the hook is used (FIFO)", async () => {
    const { agent, replies } = setup();
    agent.noteTranscript("Do you smoke?", T0 + 2900);
    expect(await runHook(agent)).toBeInstanceOf(voice.StopResponse);
    expect(replies).toHaveLength(1);
  });

  it("empty transcript: no engine call, no reply, still StopResponse", async () => {
    const { agent, h, replies } = setup();
    agent.noteTranscript("  ", T0);
    expect(await runHook(agent)).toBeInstanceOf(voice.StopResponse);
    expect(h.calls).toHaveLength(0);
    expect(replies).toHaveLength(0);
  });

  it("transcript timeout: recoverable error, no reply, StopResponse", async () => {
    const { agent, replies, published } = setup({ transcriptTimeoutMs: 20 });
    expect(await runHook(agent)).toBeInstanceOf(voice.StopResponse);
    expect(replies).toHaveLength(0);
    expect(published).toEqual([{ type: "error", message: "The patient did not catch that.", recoverable: true }]);
  });

  it("typed input goes the same path: engine, then one generateReply with speakerPrompt only", async () => {
    const { agent, h, replies } = setup();
    await agent.handleTyped("Do you smoke?");
    expect(replies).toEqual([{ instructions: "Say exactly: Now and then." }]);
    expect(h.calls[0]).toMatchObject({ kind: "turn", text: "Do you smoke?", t0: T0 + 3000 });
  });

  it("opener: onEnter speaks the engine opener", async () => {
    const { agent, h, replies } = setup();
    await agent.onEnter();
    expect(h.calls.map((c) => c.kind)).toEqual(["open"]);
    expect(replies).toHaveLength(1);
    expect((replies[0] as { instructions: string }).instructions).toMatch(/^Say exactly: /);
  });
});

describe("wireSessionEvents", () => {
  /**
   * Wire a fake session (EventEmitter) to an agent and collect side effects.
   * @returns The session, agent, harness and recorded values.
   */
  function wired() {
    const s = setup();
    const session = Object.assign(new EventEmitter(), { agentState: "listening" });
    const ended: string[] = [];
    const published: unknown[] = [];
    wireSessionEvents(session as never, s.agent, {
      publish: (e) => published.push(e),
      encounter: { end: (r: string) => ended.push(r) } as never,
    });
    return { ...s, session, ended, published };
  }

  it("final user transcripts feed the inbox; interim ones do not", async () => {
    const { session, agent } = wired();
    session.emit("user_input_transcribed", { transcript: "Do", isFinal: false, createdAt: T0 });
    session.emit("user_input_transcribed", { transcript: "Do you smoke?", isFinal: true, createdAt: T0 + 5 });
    expect(agent.inbox.size).toBe(1);
  });

  it("assistant conversation items commit; user items do not", async () => {
    const { session, h, agent } = wired();
    await agent.handleTyped("Do you smoke?");
    session.emit("conversation_item_added", { item: { type: "message", role: "user", textContent: "x", interrupted: false } });
    session.emit("conversation_item_added", { item: { type: "message", role: "assistant", textContent: "Now and then.", interrupted: false } });
    await tick();
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]?.spoken).toEqual({ heardText: "Now and then.", interrupted: false });
  });

  it("user speaking while the patient speaks marks the next turn as an interruption; speaking state gives firstAudio", async () => {
    const { session, h, agent } = wired();
    session.agentState = "speaking";
    session.emit("user_state_changed", { newState: "speaking", createdAt: T0 });
    await agent.handleTyped("Wait, one more thing");
    expect(h.calls[0]?.studentInterrupted).toBe(true);
    session.emit("agent_state_changed", { newState: "speaking", createdAt: T0 + 3500 });
    session.emit("conversation_item_added", { item: { type: "message", role: "assistant", textContent: "Hm.", interrupted: false } });
    await tick();
    expect(h.commits[0]?.extra.latency).toEqual({ marks: { firstAudio: 500 } });
  });

  it("errors are published; an unrecoverable one or a close ends the encounter", () => {
    const { session, ended, published } = wired();
    session.emit("error", { error: { recoverable: true, error: new Error("x") } });
    expect(ended).toEqual([]);
    session.emit("error", { error: { recoverable: false, error: new Error("y") } });
    expect(ended).toEqual(["error"]);
    session.emit("close", { reason: "participant_disconnected", error: null });
    expect(ended).toEqual(["error", "user"]);
    expect(published).toHaveLength(2);
  });
});

describe("TranscriptInbox", () => {
  it("hands out in order, waits when empty, times out", async () => {
    const q = new TranscriptInbox();
    q.push({ text: "a", at: 1 });
    q.push({ text: "b", at: 2 });
    expect((await q.next(10))?.text).toBe("a");
    expect((await q.next(10))?.text).toBe("b");
    const waiting = q.next(1000);
    q.push({ text: "c", at: 3 });
    expect((await waiting)?.text).toBe("c");
    expect(await q.next(10)).toBeUndefined();
    expect(q.size).toBe(0);
  });

  it("a newer waiter supersedes an older one", async () => {
    const q = new TranscriptInbox();
    const older = q.next(1000);
    const newer = q.next(1000);
    expect(await older).toBeUndefined();
    q.push({ text: "x", at: 1 });
    expect((await newer)?.text).toBe("x");
  });
});
