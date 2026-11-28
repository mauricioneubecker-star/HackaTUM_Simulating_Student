/**
 * Encounter.order (OD-10 / D-CM45, D-CM50, #77 CP4): a diagnostic order emits `diagnostic_result` in every mode,
 * writes one OrderLogLine, never calls the engine and never changes the snapshot. Fake engine, in-memory logger.
 */
import { describe, expect, it, vi } from "vitest";
import type {
  EncounterEvent,
  EncounterOptions,
  EncounterReply,
  LlmClient,
  OrderLogLine,
  TurnLogLine,
  TurnLogger,
  VipStateEvent,
} from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createEncounter, lookupDiagnostic } from "../../src/index.js";

/** The angina case without its MRI entry, so "a method the case does not define" stays testable (the real cases define all four, #79). */
const CASE = ((): ReturnType<typeof loadRepoCase> => {
  const c = structuredClone(loadRepoCase("angina-stable-001"));
  c.medical.diagnostics.imaging = (c.medical.diagnostics.imaging ?? []).filter((i) => i.modality !== "mri");
  return c;
})();

/** In-memory TurnLogger with writeOrder; `all` keeps both kinds in write order. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  orders: OrderLogLine[] = [];
  all: (TurnLogLine | OrderLogLine)[] = [];
  /** @param line Line to keep. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
    this.all.push(line);
  }
  /** @param line Order line to keep. */
  writeOrder(line: OrderLogLine): void {
    this.orders.push(line);
    this.all.push(line);
  }
  /** @returns Resolves immediately. */
  async close(): Promise<void> {}
}

/**
 * Build an Encounter on the fake engine with an auto-advancing clock (+10 ms per call).
 * @param over Option overrides.
 * @returns Encounter, engine, logger and the state events.
 */
function setup(over: Partial<EncounterOptions> = {}) {
  let t = 1_764_300_000_000;
  const engine = fakeEngineFactory.create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: {} as LlmClient,
    config: { speakerModel: "none" },
    sessionId: "order-session",
  });
  const logger = new MemoryLogger();
  const enc = createEncounter({
    engine,
    caseFile: CASE,
    logger,
    mode: "text",
    debug: false,
    allowDebug: false,
    models: { speaker: "template" },
    now: () => (t += 10),
    ...over,
  });
  const events: EncounterEvent[] = [];
  enc.on((e) => events.push(e));
  const states = (): VipStateEvent[] => events.flatMap((e) => (e.kind === "state" ? [e.event] : []));
  return { enc, engine, logger, states };
}

/**
 * Stream a reply and commit it as fully heard.
 * @param enc Encounter.
 * @param r Reply in flight.
 * @returns Nothing.
 */
async function hear(enc: ReturnType<typeof setup>["enc"], r: EncounterReply): Promise<void> {
  let text = "";
  for await (const d of r.text) text += d;
  await enc.commit(r.replyId, { heardText: text, interrupted: false });
}

describe("Encounter.order", () => {
  it("returns the case's result and emits diagnostic_result with it", async () => {
    const { enc, states } = setup();
    await hear(enc, await enc.open());
    const result = enc.order("ecg");
    expect(result).toEqual(lookupDiagnostic(CASE, "ecg"));
    expect(states().filter((e) => e.type === "diagnostic_result")).toEqual([{ type: "diagnostic_result", result }]);
  });

  it("works in student mode (no debug gate) and for a method the case does not define", () => {
    const { enc, states } = setup({ debug: false, allowDebug: false });
    const result = enc.order("mri");
    expect(result).toEqual({ method: "mri", available: false });
    expect(states()).toEqual([{ type: "diagnostic_result", result }]);
  });

  it("does not call the engine and does not change the snapshot", async () => {
    const { enc, engine } = setup();
    await hear(enc, await enc.open());
    const respond = vi.spyOn(engine, "respond");
    const open = vi.spyOn(engine, "open");
    const commit = vi.spyOn(engine, "commit");
    const before = JSON.stringify(engine.snapshot());
    for (const m of ["labs", "ecg", "xray", "mri"] as const) enc.order(m);
    expect(respond).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(JSON.stringify(engine.snapshot())).toBe(before);
  });

  it("writes one OrderLogLine per order, repeats kept, in order with the turn lines", async () => {
    const { enc, logger } = setup();
    enc.order("labs"); // before open(): turn 0
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    enc.order("labs");
    enc.order("mri");
    expect(logger.orders).toHaveLength(3);
    expect(logger.orders[0]).toEqual({
      v: "0.2",
      kind: "order",
      ts: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as unknown as string,
      sessionId: "order-session",
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "text",
      turn: 0,
      method: "labs",
      available: true,
    });
    expect(logger.orders.map((o) => [o.turn, o.method, o.available])).toEqual([
      [0, "labs", true],
      [1, "labs", true],
      [1, "mri", false],
    ]);
    expect(logger.all.map((l) => ("kind" in l ? `order:${l.method}` : `turn:${l.turn}`))).toEqual([
      "order:labs",
      "turn:0",
      "turn:1",
      "order:labs",
      "order:mri",
    ]);
    // Orders leave no trace in the turn lines.
    expect(logger.lines.flatMap((l) => l.events).filter((e) => e.startsWith("order"))).toEqual([]);
  });

  it("works with a logger that has no writeOrder", () => {
    const logger: TurnLogger = { write: () => undefined, close: async () => undefined };
    const { enc, states } = setup({ logger });
    expect(enc.order("labs").available).toBe(true);
    expect(states().map((e) => e.type)).toEqual(["diagnostic_result"]);
  });

  it("is allowed while a reply is in flight and leaves that reply pending", async () => {
    const { enc, logger } = setup();
    await hear(enc, await enc.open());
    const r = await enc.turn("Where does it hurt?");
    expect(enc.order("ecg").available).toBe(true);
    expect(enc.pendingReplyId).toBe(r.replyId);
    await hear(enc, r);
    expect(logger.lines.map((l) => l.turn)).toEqual([0, 1]);
  });

  it("throws after the session ended; control order after the end is ignored", () => {
    const { enc, logger, states } = setup();
    enc.end("user");
    expect(() => enc.order("labs")).toThrow(/has ended/);
    expect(() => enc.control({ type: "order", method: "labs" })).not.toThrow();
    expect(states().map((e) => e.type)).toEqual(["session_ended"]);
    expect(logger.orders).toEqual([]);
  });

  it("control {type:'order'} places the order", () => {
    const { enc, logger, states } = setup();
    enc.control({ type: "order", method: "xray" });
    expect(states()).toEqual([{ type: "diagnostic_result", result: lookupDiagnostic(CASE, "xray") }]);
    expect(logger.orders.map((o) => o.method)).toEqual(["xray"]);
  });
});
