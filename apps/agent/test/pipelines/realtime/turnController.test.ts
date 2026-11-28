/** TurnController (pipeline A, gated): prompt snapshot, commit mapping, latency marks, abort, typed path. No network. */
import { describe, expect, it } from "vitest";
import { TurnController, heardOfItem, trackerForTurn } from "../../../src/pipelines/realtime/TurnController.js";
import { stubEncounter, tick } from "./harness.js";

const T0 = 1_764_300_000_000;

/**
 * Build a controller over a stub encounter that records everything the realtime model would receive.
 * @param opts Stub options.
 * @returns Controller, recorded speak calls, published events, harness.
 */
function setup(opts: Parameters<typeof stubEncounter>[0] = {}) {
  const h = stubEncounter(opts);
  const spoken: string[] = [];
  const published: unknown[] = [];
  const logs: string[] = [];
  const c = new TurnController({
    encounter: h.encounter,
    speak: (i) => spoken.push(i),
    publish: (e) => published.push(e),
    log: (l) => logs.push(l),
    now: () => T0 + 5000,
  });
  return { c, h, spoken, published, logs };
}

describe("pure helpers", () => {
  it("heardOfItem maps the assistant item to a heard-text report", () => {
    expect(heardOfItem({ textContent: "Now and", interrupted: true })).toEqual({ heardText: "Now and", interrupted: true });
    expect(heardOfItem({ interrupted: false })).toEqual({ heardText: "", interrupted: false });
  });

  it("trackerForTurn keeps only the marks it can observe; absent marks stay absent", () => {
    const t = trackerForTurn({ t0: T0, eouMs: 600, transcriptAt: T0 + 900 });
    t.onAgentSpeaking(T0 + 1500);
    expect(t.take()).toEqual({ marks: { eou: 600, transcriptFinal: 900, firstAudio: 1500 } });
    const bare = trackerForTurn({ t0: T0 });
    expect(bare.take()).toEqual({ marks: {} });
  });
});

describe("TurnController gated flow", () => {
  it("prompt snapshot: the realtime model gets exactly speakerPrompt and nothing else", async () => {
    const { c, spoken, h } = setup();
    await c.turn({ text: "Do you smoke?", t0: T0 });
    expect(spoken).toEqual(["Say exactly: Now and then."]);
    // the only thing sent is the engine's string: no student text, no persona, no case data
    expect(spoken[0]).not.toMatch(/smoke/i);
    expect(h.calls.map((x) => x.kind)).toEqual(["turn"]);
    expect(h.calls[0]).toMatchObject({ text: "Do you smoke?", t0: T0, studentInterrupted: false });
  });

  it("opener: engine opener spoken the same way, once", async () => {
    const { c, spoken, h } = setup();
    await c.open();
    await c.open();
    expect(h.calls.map((x) => x.kind)).toEqual(["open"]);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatch(/^Say exactly: .+/);
  });

  it("commits the heard transcript with the observed latency marks (typed turn: t0 only plus firstAudio)", async () => {
    const { c, spoken, h } = setup();
    await c.turn({ text: "Do you smoke?", t0: T0, eouMs: 650, transcriptAt: T0 + 1000 });
    c.noteAgentSpeaking(T0 + 2100);
    await c.onAssistantItem({ textContent: "Now and then.", interrupted: false });
    expect(spoken).toHaveLength(1);
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]).toMatchObject({
      spoken: { heardText: "Now and then.", interrupted: false },
      extra: { latency: { marks: { eou: 650, transcriptFinal: 1000, firstAudio: 2100 } } },
    });
    expect(h.engine.snapshot().facts["F-smoking"]?.stage).toBe("vague");
  });

  it("an interrupted item commits interrupted with the truncated text; the fact stays releasable", async () => {
    const { c, h } = setup();
    await c.turn({ text: "How many cigarettes a day?", t0: T0 });
    await c.onAssistantItem({ textContent: "Well, I", interrupted: true });
    expect(h.commits[0]?.spoken).toEqual({ heardText: "Well, I", interrupted: true });
    expect(h.engine.snapshot().facts["F-smoking"]?.stage).toBe("hidden");
  });

  it("a second assistant item without a waiting reply is not committed", async () => {
    const { c, h, logs } = setup();
    await c.turn({ text: "Do you smoke?", t0: T0 });
    await c.onAssistantItem({ textContent: "Now and then.", interrupted: false });
    await c.onAssistantItem({ textContent: "Now and then.", interrupted: false });
    expect(h.commits).toHaveLength(1);
    expect(logs.some((l) => /without a waiting reply/.test(l))).toBe(true);
  });

  it("typed barge-in: studentInterrupted is passed once, then reset", async () => {
    const { c, h } = setup();
    c.noteUserTurnStarted(true);
    await c.turn({ text: "Do you smoke?", t0: T0 });
    await c.turn({ text: "Any allergies?", t0: T0 + 10 });
    expect(h.calls.map((x) => x.studentInterrupted)).toEqual([true, false]);
  });

  it("empty text makes no engine call", async () => {
    const { c, h, spoken } = setup();
    await c.turn({ text: "   ", t0: T0 });
    expect(h.calls).toHaveLength(0);
    expect(spoken).toHaveLength(0);
  });

  it("a newer turn aborts the older engine call; the aborted reply is committed unspoken and not voiced", async () => {
    let release!: () => void;
    let gate: Promise<void> | undefined = new Promise<void>((r) => (release = r));
    const { c, h, spoken } = setup({ hold: () => gate });
    const first = c.turn({ text: "Do you smoke?", t0: T0 });
    await tick(5);
    gate = undefined;
    const second = c.turn({ text: "Any allergies?", t0: T0 + 10 });
    release();
    await Promise.all([first, second]);
    await tick();
    expect(h.calls[0]?.signal?.aborted).toBe(true);
    expect(spoken).toHaveLength(1);
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]).toMatchObject({ spoken: { heardText: "", interrupted: true }, extra: { events: ["reply_aborted"] } });
  });

  it("a reply without speakerPrompt is not voiced: error event and unspoken commit", async () => {
    const { c, h, spoken, published } = setup({ dropPrompt: true });
    await c.turn({ text: "Do you smoke?", t0: T0 });
    await tick();
    expect(spoken).toHaveLength(0);
    expect(published).toEqual([{ type: "error", message: "The patient could not answer just now.", recoverable: true }]);
    expect(h.commits[0]?.extra.events).toEqual(["no_speaker_prompt"]);
  });

  it("a failing engine call publishes a recoverable error and does not speak", async () => {
    const { c, h, spoken, published } = setup();
    h.encounter.turn = async () => {
      throw new Error("boom");
    };
    await c.turn({ text: "Do you smoke?", t0: T0 });
    expect(spoken).toHaveLength(0);
    expect(published).toHaveLength(1);
  });

  it("an ended encounter makes no engine call", async () => {
    const { c, h } = setup();
    h.end();
    await c.turn({ text: "Do you smoke?", t0: T0 });
    expect(h.calls).toHaveLength(0);
  });

  it("a failing speak() is reported and the reply committed unspoken", async () => {
    const h = stubEncounter();
    const published: unknown[] = [];
    const c = new TurnController({
      encounter: h.encounter,
      speak: () => {
        throw new Error("session closed");
      },
      publish: (e) => published.push(e),
      log: () => {},
    });
    await c.turn({ text: "Do you smoke?", t0: T0 });
    await tick();
    expect(published).toHaveLength(1);
    expect(h.commits[0]?.extra.events).toEqual(["speak_failed"]);
  });
});
