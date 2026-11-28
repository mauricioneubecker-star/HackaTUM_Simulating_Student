/** TurnController round-2 review fixes (#14): unanswered text kept, noise turns, minInterruptionMs, late assistant item. No network. */
import { describe, expect, it } from "vitest";
import { TurnController } from "../../../src/pipelines/realtime/TurnController.js";
import { FakeHandle, assistantItem, stubEncounter, tick } from "./harness.js";

const T0 = 1_764_300_000_000;

/**
 * Build a controller over a stub encounter.
 * @param opts Stub options.
 * @param copts Controller options.
 * @returns Controller, harness, spoken prompts, handles.
 */
function setup(opts: Parameters<typeof stubEncounter>[0] = {}, copts: { minInterruptionMs?: number; lateItemWaitMs?: number } = {}) {
  const h = stubEncounter(opts);
  const spoken: string[] = [];
  const handles: FakeHandle[] = [];
  const c = new TurnController({
    encounter: h.encounter,
    speak: (i) => {
      spoken.push(i);
      const handle = new FakeHandle();
      handles.push(handle);
      return handle;
    },
    log: () => {},
    now: () => T0 + 5000,
    ...copts,
  });
  return { c, h, spoken, handles };
}

describe("unanswered text, noise turns, minInterruptionMs (#14 finding 2)", () => {
  it("regression: split utterance: the aborted first part is sent joined with the next turn", async () => {
    let release!: () => void;
    let gate: Promise<void> | undefined = new Promise<void>((r) => (release = r));
    const { c, h, spoken } = setup({ hold: () => gate });
    const first = c.turn({ text: "I've had chest pain", t0: T0 });
    await tick(5);
    gate = undefined;
    c.noteUserTurnStarted(false); // "... since Tuesday" starts (no minimum configured: abort at once)
    expect(h.calls[0]?.signal?.aborted).toBe(true);
    release();
    await first;
    await c.turn({ text: "since Tuesday", t0: T0 + 10 });
    expect(h.calls.map((x) => x.text)).toEqual(["I've had chest pain", "I've had chest pain since Tuesday"]);
    expect(spoken).toHaveLength(1);
  });

  it("regression: a cough (shorter than minInterruptionMs) during the engine call does not abort it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { c, h, spoken } = setup({ hold: () => gate }, { minInterruptionMs: 80 });
    const first = c.turn({ text: "Do you smoke?", t0: T0 });
    await tick(5);
    c.noteUserTurnStarted(false);
    await tick(20);
    c.noteUserTurnEnded();
    const cough = c.turn({ text: "", t0: T0 + 50 }); // empty transcript
    await tick(120);
    expect(h.calls[0]?.signal?.aborted).toBe(false);
    release();
    await Promise.all([first, cough]);
    expect(h.calls).toHaveLength(1);
    expect(spoken).toHaveLength(1);
  });

  it("speech that lasts at least minInterruptionMs aborts the engine call", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { c, h } = setup({ hold: () => gate }, { minInterruptionMs: 20 });
    const first = c.turn({ text: "Do you smoke?", t0: T0 });
    await tick(5);
    c.noteUserTurnStarted(false);
    await tick(50);
    expect(h.calls[0]?.signal?.aborted).toBe(true);
    release();
    await first;
  });

  it("regression: a cough after an aborted turn re-sends the unanswered text (no silence)", async () => {
    let release!: () => void;
    let gate: Promise<void> | undefined = new Promise<void>((r) => (release = r));
    const { c, h, spoken } = setup({ hold: () => gate });
    const first = c.turn({ text: "Do you smoke?", t0: T0 });
    await tick(5);
    gate = undefined;
    c.noteUserTurnStarted(false);
    c.noteUserTurnEnded();
    release();
    await first;
    expect(spoken).toHaveLength(0);
    await c.turn({ text: "  ", t0: T0 + 100 }); // the cough: empty transcript
    expect(h.calls.map((x) => x.text)).toEqual(["Do you smoke?", "Do you smoke?"]);
    expect(spoken).toHaveLength(1);
    await c.turn({ text: "", t0: T0 + 200 }); // answered now: a further empty turn does nothing
    expect(h.calls).toHaveLength(2);
  });

  it("an empty turn with nothing unanswered makes no engine call", async () => {
    const { c, h } = setup();
    await c.turn({ text: "", t0: T0 });
    expect(h.calls).toHaveLength(0);
  });
});

describe("late assistant item (#14 finding 3)", () => {
  it("regression: handle done without an item after audio started: a late item is still committed as heard", async () => {
    const { c, h, handles } = setup({}, { lateItemWaitMs: 200 });
    await c.turn({ text: "Do you smoke?", t0: T0 });
    c.noteAgentSpeaking(T0 + 1000);
    handles[0]!.finish([]); // watchdog marked it done
    setTimeout(() => handles[0]!.addItem(assistantItem("Now and", true)), 40);
    await tick(120);
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]?.spoken).toEqual({ heardText: "Now and", interrupted: true });
  });

  it("no late item: committed unspoken after the bounded wait; without audio it commits at once", async () => {
    const { c, h, handles } = setup({}, { lateItemWaitMs: 60 });
    await c.turn({ text: "Do you smoke?", t0: T0 });
    c.noteAgentSpeaking(T0 + 1000);
    handles[0]!.finish([]);
    await tick(20);
    expect(h.commits).toHaveLength(0);
    await tick(100);
    expect(h.commits[0]?.extra.events).toEqual(["reply_aborted"]);
    await c.turn({ text: "Any allergies?", t0: T0 + 2000 });
    handles[1]!.finish([]); // audio never started
    await tick(5);
    expect(h.commits).toHaveLength(2);
  });
});
