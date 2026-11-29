/**
 * #135 (T-LM9): the Encounter places the diagnostic orders the brain heard in the student's words
 * (`reply.plan.orders`) right after `engine.respond`. Fake engine whose replies carry preset orders, in-memory
 * logger; no brain, no network.
 */
import { describe, expect, it, vi } from "vitest";
import type {
  EncounterEvent,
  EncounterOptions,
  EncounterReply,
  LlmClient,
  OrderLogLine,
  PatientEngine,
  TurnLogLine,
  TurnLogger,
  TurnPlan,
  VipStateEvent,
} from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createEncounter, lookupDiagnostic, orderSpeechFromEnv, pickSwitches } from "../../src/index.js";

const CASE = loadRepoCase("angina-stable-001");

/** In-memory TurnLogger with writeOrder. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  orders: OrderLogLine[] = [];
  /** @param line Line to keep. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @param line Order line to keep. */
  writeOrder(line: OrderLogLine): void {
    this.orders.push(line);
  }
  /** @returns Resolves immediately. */
  async close(): Promise<void> {}
}

/**
 * Build an Encounter on a fake engine whose next `respond` replies carry `next.orders` on their plan.
 * @param over Option overrides.
 * @returns Encounter, engine, logger, the state events and the slot for the next reply's orders.
 */
function setup(over: Partial<EncounterOptions> = {}) {
  let t = 1_764_300_000_000;
  const inner = fakeEngineFactory.create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: {} as LlmClient,
    config: { speakerModel: "none" },
    sessionId: "order-speech-session",
  });
  const next: { orders?: TurnPlan["orders"] } = {};
  const engine: PatientEngine = {
    sessionId: inner.sessionId,
    caseId: inner.caseId,
    personaId: inner.personaId,
    profile: inner.profile,
    open: (signal) => inner.open(signal),
    respond: async (text, opts) => {
      const reply = await inner.respond(text, opts);
      return next.orders ? { ...reply, plan: { ...reply.plan, orders: next.orders } } : reply;
    },
    commit: (id, spoken) => inner.commit(id, spoken),
    snapshot: () => inner.snapshot(),
  };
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
  const results = () => states().flatMap((e) => (e.type === "diagnostic_result" ? [e.result] : []));
  return { enc, engine, logger, states, results, next };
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

describe("Encounter.turn: orders from speech (#135)", () => {
  it("a chest X-ray on the plan → diagnostic_result, an order line with source speech, region and indication, the event on the turn line", async () => {
    const { enc, logger, results, states, next } = setup();
    await hear(enc, await enc.open());
    next.orders = [{ method: "xray", region: "chest" }];
    const reply = await enc.turn("I'm going to order a chest X-ray.");
    // Placed before the reply is handed to the transport, so the result is on this turn's stream.
    expect(results()).toEqual([lookupDiagnostic(CASE, "xray", "chest", { patientSex: "male" })]); // P-downplayer is male (#194)
    expect(states().at(-1)?.type).toBe("patient_emotion");
    expect(logger.orders).toEqual([
      expect.objectContaining({ kind: "order", method: "xray", region: "chest", indication: "plausible", source: "speech", turn: 1, available: true }),
    ]);
    await hear(enc, reply);
    expect(logger.lines.at(-1)?.events).toContain("order:xray:chest");
    // The next turn's line does not repeat it.
    next.orders = undefined;
    await hear(enc, await enc.turn("Do you smoke?"));
    expect(logger.lines.at(-1)?.events ?? []).not.toContain("order:xray:chest");
    expect(logger.orders).toHaveLength(1);
  });

  it("labs and ecg need no region; several orders of one turn are all placed, in order", async () => {
    const { enc, logger, results, next } = setup();
    await hear(enc, await enc.open());
    next.orders = [{ method: "labs" }, { method: "ecg" }];
    await hear(enc, await enc.turn("Let's get some bloods and an ECG."));
    expect(results().map((r) => r.method)).toEqual(["labs", "ecg"]);
    expect(logger.orders.map((o) => [o.method, o.source, o.indication, o.region])).toEqual([
      ["labs", "speech", "must", undefined],
      ["ecg", "speech", "must", undefined],
    ]);
    expect(logger.lines.at(-1)?.events).toEqual(expect.arrayContaining(["order:labs", "order:ecg"]));
  });

  it("imaging without a region places nothing and logs order_incomplete:<method>", async () => {
    const { enc, logger, results, next } = setup();
    await hear(enc, await enc.open());
    next.orders = [{ method: "xray" }, { method: "mri" }];
    await hear(enc, await enc.turn("Let's get an X-ray and an MRI."));
    expect(results()).toEqual([]);
    expect(logger.orders).toEqual([]);
    expect(logger.lines.at(-1)?.events).toEqual(expect.arrayContaining(["order_incomplete:xray", "order_incomplete:mri"]));
  });

  it("review of A2: imaging of a body part that is no region is placed without one: the region-less entry, else not available", async () => {
    const { enc, logger, results, next } = setup();
    await hear(enc, await enc.open());
    // Angina: the X-ray entry is the chest film (never the answer for a shoulder), the MRI entry has no region.
    next.orders = [{ method: "xray", regionUnknown: true }, { method: "mri", regionUnknown: true }];
    await hear(enc, await enc.turn("Let's get an X-ray and an MRI of your shoulder."));
    expect(results()).toEqual([{ method: "xray", available: false }, lookupDiagnostic(CASE, "mri")]);
    expect(results()[1]).toMatchObject({ method: "mri", available: true });
    expect(results()[1]).not.toHaveProperty("region");
    expect(logger.orders.map((o) => [o.method, o.region, o.available, o.source])).toEqual([
      ["xray", undefined, false, "speech"],
      ["mri", undefined, true, "speech"],
    ]);
    const events = logger.lines.at(-1)?.events ?? [];
    expect(events).toEqual(expect.arrayContaining(["order:xray", "order_region_unknown:xray", "order:mri", "order_region_unknown:mri"]));
    expect(events.filter((e) => e.startsWith("order_incomplete"))).toEqual([]);
  });

  it("kill switch: orderDetection false places nothing and adds no event; order() still works", async () => {
    const { enc, logger, results, next } = setup({ orderDetection: false });
    await hear(enc, await enc.open());
    next.orders = [{ method: "ecg" }, { method: "xray" }];
    await hear(enc, await enc.turn("Let's get an ECG."));
    expect(results()).toEqual([]);
    expect(logger.orders).toEqual([]);
    expect((logger.lines.at(-1)?.events ?? []).filter((e) => e.startsWith("order"))).toEqual([]);
    enc.order("ecg");
    expect(logger.orders.map((o) => o.source)).toEqual(["button"]);
  });

  it("a plan without orders places nothing; a button order keeps source button", async () => {
    const { enc, logger, results } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Have you ever had a chest X-ray?"));
    expect(results()).toEqual([]);
    enc.order("xray", "chest");
    expect(logger.orders.map((o) => o.source)).toEqual(["button"]);
  });

  it("an order that fails does not throw into the turn: the reply comes back, the event says so", async () => {
    const { enc, logger, next } = setup();
    await hear(enc, await enc.open());
    vi.spyOn(logger, "writeOrder").mockImplementation(() => {
      throw new Error("disk full");
    });
    next.orders = [{ method: "ecg" }];
    const reply = await enc.turn("Let's get an ECG.");
    await hear(enc, reply);
    expect(logger.lines.at(-1)?.events).toContain("order_failed:ecg");
  });

  it("review: an aborted turn places nothing; the re-sent text places the order once", async () => {
    const { enc, logger, results, next } = setup({ mode: "voice" });
    await hear(enc, await enc.open());
    next.orders = [{ method: "ecg" }];
    // Voice: the student talks on while the engine answers. The reply is discarded and its text is sent again.
    const abort = new AbortController();
    abort.abort();
    const dropped = await enc.turn("Let's get an ECG", { signal: abort.signal });
    expect(results()).toEqual([]);
    expect(logger.orders).toEqual([]);
    await enc.commit(dropped.replyId, { heardText: "", interrupted: true }, { events: ["reply_aborted"] });
    expect((logger.lines.at(-1)?.events ?? []).filter((e) => e.startsWith("order"))).toEqual([]);
    await hear(enc, await enc.turn("Let's get an ECG and tell me about the pain"));
    expect(results().map((r) => r.method)).toEqual(["ecg"]);
    expect(logger.orders).toHaveLength(1);
    expect(logger.lines.at(-1)?.events).toContain("order:ecg");
  });

  it("the engine's snapshot is the same with and without the spoken order", async () => {
    const a = setup();
    const b = setup({ orderDetection: false });
    for (const s of [a, b]) {
      await hear(s.enc, await s.enc.open());
      s.next.orders = [{ method: "labs" }];
      await hear(s.enc, await s.enc.turn("I would like to order some bloods."));
    }
    expect(a.engine.snapshot()).toEqual(b.engine.snapshot());
  });
});

describe("ORDER_SPEECH (kill switch env)", () => {
  it("is on by default and off for 0 / false / off / no", () => {
    for (const v of [undefined, "", "1", "on", "true"]) expect(orderSpeechFromEnv({ ORDER_SPEECH: v }), String(v)).toBe(true);
    for (const v of ["0", "false", "off", "no", " OFF "]) expect(orderSpeechFromEnv({ ORDER_SPEECH: v }), v).toBe(false);
  });

  it("is recorded in the session start line's switches", () => {
    expect(pickSwitches({ ORDER_SPEECH: "off" })).toEqual({ ORDER_SPEECH: "off" });
  });
});
