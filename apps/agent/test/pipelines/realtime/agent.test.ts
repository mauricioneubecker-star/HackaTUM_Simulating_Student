/**
 * RealtimePatientAgent harness (pipeline A): the hook mapping against a stub session. `generateReply` is the seam the
 * realtime model sits behind, so asserting its arguments is the prompt snapshot. No LiveKit room, no network.
 */
import { EventEmitter } from "node:events";
import { voice } from "@livekit/agents";
import { describe, expect, it } from "vitest";
import { RealtimePatientAgent, makeTypedInputCallback, wireSessionEvents } from "../../../src/pipelines/realtime/index.js";
import { TranscriptInbox } from "../../../src/pipelines/realtime/TranscriptInbox.js";
import { FakeHandle, assistantItem, stubEncounter, tick } from "./harness.js";

const T0 = 1_764_300_000_000;

/**
 * Build an agent whose `session` is a stub recording `generateReply` calls.
 * @param opts Stub encounter options and the transcript timeout.
 * @returns Agent, recorded generateReply arguments, published events, harness.
 */
function setup(opts: { transcriptTimeoutMs?: number; dropPrompt?: boolean } = {}) {
  const h = stubEncounter(opts.dropPrompt ? { dropPrompt: true } : {});
  const replies: unknown[] = [];
  const handles: FakeHandle[] = [];
  const published: unknown[] = [];
  const agent = new RealtimePatientAgent({
    encounter: h.encounter,
    publish: (e) => published.push(e),
    log: () => {},
    now: () => T0 + 3000,
    transcriptTimeoutMs: opts.transcriptTimeoutMs ?? 200,
  });
  Object.defineProperty(agent, "session", {
    get: () => ({
      generateReply: (o: unknown) => {
        replies.push(o);
        const handle = new FakeHandle();
        handles.push(handle);
        return handle;
      },
      agentState: "listening",
    }),
  });
  return { agent, h, replies, handles, published };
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
    const { agent, h, replies, handles } = setup();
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
    handles[0]!.finish([assistantItem("Now and then.")]);
    await tick();
    expect(h.commits[0]?.extra.latency).toEqual({ marks: { eou: 1000, transcriptFinal: 900, firstAudio: 1400 } });
  });

  it("regression: a transcript queued before the hook belongs to an older turn and is dropped (no off-by-one)", async () => {
    const { agent, h, replies } = setup({ transcriptTimeoutMs: 40 });
    agent.noteTranscript("OLD utterance", T0 + 1000);
    const hook = runHook(agent);
    await tick(5);
    agent.noteTranscript("Do you smoke?", T0 + 2900);
    expect(await hook).toBeInstanceOf(voice.StopResponse);
    expect(h.calls.map((c) => c.text)).toEqual(["Do you smoke?"]);
    expect(replies).toHaveLength(1);
  });

  it("regression: the late final of a timed-out turn is dropped BY ITEM ID, so the next turn answers its own utterance", async () => {
    const { agent, h } = setup({ transcriptTimeoutMs: 20 });
    agent.notePartialTranscript("item-N"); // turn N's transcription started but its final is slow
    expect(await runHook(agent)).toBeInstanceOf(voice.StopResponse); // turn N: timeout
    expect(h.calls).toHaveLength(0);
    const hook = runHook(agent); // turn N+1 starts waiting
    await tick(5);
    agent.noteTranscript("late transcript of N", T0 + 3500, "item-N"); // arrives late: dropped by id
    agent.noteTranscript("Do you smoke?", T0 + 3600, "item-N1"); // belongs to N+1
    expect(await hook).toBeInstanceOf(voice.StopResponse);
    expect(h.calls.map((c) => c.text)).toEqual(["Do you smoke?"]);
  });

  it("regression (HIGH, #14): a timed-out turn whose transcript never comes does not eat the following turns", async () => {
    const { agent, h, replies, handles } = setup({ transcriptTimeoutMs: 20 });
    expect(await runHook(agent)).toBeInstanceOf(voice.StopResponse); // turn N: no partial, no final, ever
    for (const [i, text] of ["Do you smoke?", "Any allergies?"].entries()) {
      const hook = runHook(agent);
      await tick(5);
      agent.notePartialTranscript(`item-${i}`);
      agent.noteTranscript(text, T0 + 4000 + i, `item-${i}`);
      expect(await hook).toBeInstanceOf(voice.StopResponse);
      handles[i]?.finish([assistantItem("ok")]);
    }
    expect(h.calls.map((c) => c.text)).toEqual(["Do you smoke?", "Any allergies?"]);
    expect(replies).toHaveLength(2);
  });

  it("a final without an item id is never dropped by a late mark", async () => {
    const { agent, h } = setup({ transcriptTimeoutMs: 20 });
    agent.notePartialTranscript("item-N");
    await runHook(agent);
    const hook = runHook(agent);
    await tick(5);
    agent.noteTranscript("Do you smoke?", T0 + 3600);
    await hook;
    expect(h.calls.map((c) => c.text)).toEqual(["Do you smoke?"]);
  });

  it("regression: t0 is the speech end captured before the transcript wait", async () => {
    const { agent, h } = setup();
    agent.noteUserState("listening", false, T0 + 2000);
    const hook = runHook(agent);
    await tick(5);
    agent.noteUserState("listening", false, T0 + 2800); // later speech end during the wait must not move t0
    agent.noteTranscript("Do you smoke?", T0 + 2900);
    await hook;
    expect(h.calls[0]?.t0).toBe(T0 + 2000);
  });

  it("regression: an ended encounter gets no 'did not catch that' event and no engine call", async () => {
    const { agent, h, published, replies } = setup({ transcriptTimeoutMs: 20 });
    const hook = runHook(agent);
    await tick(5);
    h.end();
    expect(await hook).toBeInstanceOf(voice.StopResponse);
    expect(published).toEqual([]);
    expect(h.calls).toHaveLength(0);
    expect(replies).toHaveLength(0);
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

  it("final user transcripts feed the inbox; interim ones do not, but their item id is tracked as pending", async () => {
    const { session, agent } = wired();
    session.emit("user_input_transcribed", { transcript: "Do", isFinal: false, itemId: "i1", createdAt: T0 });
    session.emit("user_input_transcribed", { transcript: "", isFinal: false, itemId: null, createdAt: T0 });
    expect(agent.inbox.size).toBe(0);
    expect(agent.inbox.markLate()).toEqual(["i1"]);
    session.emit("user_input_transcribed", { transcript: "Do you smoke?", isFinal: true, itemId: "i2", createdAt: T0 + 5 });
    expect(agent.inbox.size).toBe(1);
  });

  it("commits come from the reply's speech handle, not from session conversation items", async () => {
    const { session, h, agent, handles } = wired();
    await agent.handleTyped("Do you smoke?");
    session.emit("conversation_item_added", { item: { type: "message", role: "assistant", textContent: "Now and then.", interrupted: false } });
    await tick();
    expect(h.commits).toHaveLength(0);
    handles[0]!.finish([assistantItem("Now and then.")]);
    await tick();
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]?.spoken).toEqual({ heardText: "Now and then.", interrupted: false });
  });

  it("regression: user_state_changed to speaking aborts the in-flight engine call", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const hh = stubEncounter({ hold: () => gate });
    const agent = new RealtimePatientAgent({ encounter: hh.encounter, log: () => {}, now: () => T0 });
    Object.defineProperty(agent, "session", { get: () => ({ generateReply: () => new FakeHandle() }) });
    const typed = agent.handleTyped("Do you smoke?");
    await tick(5);
    agent.noteUserState("speaking", false, T0 + 10);
    expect(hh.calls[0]?.signal?.aborted).toBe(true);
    release();
    await typed;
    await tick();
    expect(hh.commits[0]?.extra.events).toEqual(["reply_aborted"]);
  });

  it("user speaking while the patient speaks marks the next turn as an interruption; speaking state gives firstAudio", async () => {
    const { session, h, agent, handles } = wired();
    session.agentState = "speaking";
    session.emit("user_state_changed", { newState: "speaking", createdAt: T0 });
    await agent.handleTyped("Wait, one more thing");
    expect(h.calls[0]?.studentInterrupted).toBe(true);
    session.emit("agent_state_changed", { newState: "speaking", createdAt: T0 + 3500 });
    handles[0]!.finish([assistantItem("Hm.")]);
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

describe("TranscriptInbox late ids", () => {
  it("a timed-out turn with no pending id adds no mark", () => {
    const q = new TranscriptInbox();
    expect(q.markLate()).toEqual([]);
    expect(q.push({ text: "x", at: 1, itemId: "a" })).toBe(true);
  });

  it("only items that sent partials are marked; their final is dropped once", () => {
    const q = new TranscriptInbox();
    q.notePartial("a");
    q.push({ text: "done", at: 1, itemId: "b" });
    expect(q.markLate()).toEqual(["a"]);
    expect(q.push({ text: "late", at: 2, itemId: "a" })).toBe(false);
    expect(q.push({ text: "again", at: 3, itemId: "a" })).toBe(true);
  });
});

describe("typed barge-in (#14 finding 4)", () => {
  it("awaits the interruption before the engine turn starts", async () => {
    const { agent, h } = setup();
    let finish!: () => void;
    const order: string[] = [];
    const sess = {
      agentState: "speaking",
      interrupt: () => ({
        await: new Promise<void>((r) => {
          finish = () => {
            order.push("interrupted");
            r();
          };
        }),
      }),
    };
    const cb = makeTypedInputCallback(agent, 1000);
    const p = cb(sess, { text: "Do you smoke?" });
    await tick(20);
    expect(h.calls).toHaveLength(0); // not started while the interruption is pending
    finish();
    await p;
    expect(order).toEqual(["interrupted"]);
    expect(h.calls.map((c) => c.text)).toEqual(["Do you smoke?"]);
    expect(h.calls[0]?.studentInterrupted).toBe(true);
  });

  it("the wait is bounded and an interrupt() that throws does not block the typed turn", async () => {
    const { agent, h } = setup();
    await makeTypedInputCallback(agent, 30)({ agentState: "listening", interrupt: () => ({ await: new Promise<void>(() => {}) }) }, { text: "a" });
    await makeTypedInputCallback(agent, 30)(
      {
        agentState: "listening",
        interrupt: () => {
          throw new Error("AgentSession is not running");
        },
      },
      { text: "b" },
    );
    expect(h.calls.map((c) => c.text)).toEqual(["a", "b"]);
  });
});
