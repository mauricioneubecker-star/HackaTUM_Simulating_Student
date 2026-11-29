/**
 * Encounter tests (T-CM6 S1.0 / S1.0b, brief docs/build/T-CM6-demo-integration.md §3.0): fake engine, in-memory
 * TurnLogger, injected clock. No LiveKit, no Fastify, no network.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  BodyPoint,
  EncounterEvent,
  MvpCaseFile,
  EncounterOptions,
  EncounterReply,
  LatencyMarkName,
  LlmClient,
  PatientEngine,
  PatientReply,
  ReplyResult,
  TurnLogLine,
  TurnLogger,
  VipStateEvent,
} from "@vip/shared";
import { FIXTURE_TEXT_OPEN_TURN, FIXTURE_TEXT_STUDENT_TURN, fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { buildTurnLogLine, createEncounter } from "../../src/index.js";

const CASE = loadRepoCase("angina-stable-001");

/** In-memory TurnLogger. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  closed = false;
  /** @param line Line to keep. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @returns Resolves immediately. */
  async close(): Promise<void> {
    this.closed = true;
  }
}

/**
 * Build an Encounter on the fake engine with an auto-advancing clock (+10 ms per call).
 * @param over Option overrides.
 * @returns Encounter, logger, collected events and helpers.
 */
function setup(over: Partial<EncounterOptions> = {}) {
  let t = 1_764_300_000_000;
  const engine = over.engine ?? fakeEngineFactory.create({
    caseFile: over.caseFile ?? CASE,
    personaId: "P-downplayer",
    llm: {} as LlmClient,
    config: { speakerModel: "none" },
    sessionId: "fixture-session",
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
  return { enc, engine, logger, events, states };
}

/**
 * Stream a reply to the end.
 * @param r Reply in flight.
 * @returns Full text.
 */
async function read(r: EncounterReply): Promise<string> {
  let s = "";
  for await (const d of r.text) s += d;
  return s;
}

/**
 * Stream a reply and commit it as fully heard (text mode).
 * @param enc Encounter.
 * @param r Reply in flight.
 * @returns Full text.
 */
async function hear(enc: ReturnType<typeof setup>["enc"], r: EncounterReply): Promise<string> {
  const text = await read(r);
  await enc.commit(r.replyId, { heardText: text, interrupted: false });
  return text;
}

/**
 * State-event types of a fixture.
 * @param fixture SSE fixture.
 * @returns The `state` events' types in order.
 */
const fixtureStateTypes = (fixture: typeof FIXTURE_TEXT_OPEN_TURN): string[] =>
  fixture.flatMap((e) => (e.type === "state" ? [e.event.type] : []));

/** Mark order of a text-mode turn (the first delta = firstAudio comes before the first full sentence). */
const TEXT_MARK_ORDER: LatencyMarkName[] = ["brainStart", "firstAudio", "firstSentenceReady", "replyEnd"];

/** Zod mirror of TurnLogLine v0.2 (packages/shared/src/turnlog.ts). */
const Stage = z.enum(["vague", "full", "untruth", "corrected"]);
const TurnLogLineSchema = z.strictObject({
  v: z.literal("0.2"),
  ts: z.iso.datetime(),
  sessionId: z.string(),
  caseId: z.string(),
  personaId: z.string(),
  mode: z.enum(["voice", "text", "cli", "eval"]),
  engine: z.string(),
  pipeline: z.enum(["cascade", "realtime"]).optional(),
  models: z.strictObject({
    speaker: z.string(),
    analyzer: z.string().optional(),
    stt: z.string().optional(),
    tts: z.string().optional(),
  }),
  turn: z.number().int().min(0),
  student: z.string(),
  patientRaw: z.string(),
  patientHeard: z.string(),
  interrupted: z.boolean(),
  topics: z.array(z.string()),
  acts: z.array(z.string()),
  analyzer: z.enum(["rules", "llm", "rules+llm", "llm_timeout"]),
  director: z.looseObject({ source: z.enum(["llm", "rules", "fallback"]).optional() }).optional(),
  released: z.array(z.strictObject({ id: z.string(), toStage: Stage, because: z.string() })),
  revealed: z.array(z.strictObject({ id: z.string(), stage: Stage })),
  iceRevealed: z.array(z.string()),
  iceReleased: z.array(z.string()).optional(),
  deflections: z.array(z.strictObject({ topic: z.string(), reason: z.enum(["rapport_too_low", "not_in_case"]) })),
  rapport: z.number(),
  affect: z.object({ label: z.string(), intensity: z.number() }),
  ttsInstructions: z.string().optional(),
  ttsVoice: z.string().optional(),
  withheld: z.array(z.strictObject({ id: z.string(), topic: z.string(), why: z.string() })).optional(),
  filler: z.strictObject({ category: z.enum(["hesitant", "thinking", "quick", "emotional"]), phrase: z.string(), reason: z.string(), startMs: z.number() }).optional(),
  latency: z.object({
    analyzeMs: z.number(),
    planMs: z.number(),
    firstAudioMs: z.number().optional(),
    marks: z.record(z.string(), z.number().min(0)).optional(),
  }),
  tokens: z.strictObject({
    speakerIn: z.number(),
    speakerOut: z.number(),
    speakerCached: z.number().optional(),
    analyzerIn: z.number().optional(),
    analyzerOut: z.number().optional(),
  }),
  events: z.array(z.string()),
});

describe("Encounter: events", () => {
  it("open() emits session_started then patient_emotion, like FIXTURE_TEXT_OPEN_TURN", async () => {
    const { enc, states } = setup();
    const r = await enc.open();
    expect(states().map((e) => e.type)).toEqual(fixtureStateTypes(FIXTURE_TEXT_OPEN_TURN));
    const fixtureStart = FIXTURE_TEXT_OPEN_TURN[0]!;
    if (fixtureStart.type !== "state") throw new Error("fixture changed");
    expect(states()[0]).toEqual({ ...fixtureStart.event, doorNote: CASE.medical.scenario.doorNote });
    expect(states()[1]).toMatchObject({ type: "patient_emotion", turn: 0, emotion: "neutral", intensity: 0.2 });
    expect(typeof (states()[1] as { at?: number }).at).toBe("number");
    expect(r).toMatchObject({ turn: 0, ending: false, emotion: { label: "neutral" } });
    expect(r).not.toHaveProperty("plan");
    expect(await read(r)).toBe(CASE.personas[0].opener);
    expect(enc.pendingReplyId).toBe(r.replyId);
  });

  it("student turn in tutor mode: patient_emotion then turn_debug, like FIXTURE_TEXT_STUDENT_TURN", async () => {
    const { enc, states } = setup({ debug: true, allowDebug: true });
    await hear(enc, await enc.open());
    const before = states().length;
    const r = await enc.turn("Do you smoke?");
    expect(await hear(enc, r)).toBe("Now and then.");
    const turnStates = states().slice(before);
    expect(turnStates.map((e) => e.type)).toEqual(fixtureStateTypes(FIXTURE_TEXT_STUDENT_TURN));
    const dbg = turnStates[1];
    if (dbg?.type !== "turn_debug") throw new Error("no turn_debug");
    expect(dbg.debug.released.map((x) => [x.id, x.toStage])).toEqual([["F-smoking", "vague"]]);
    expect(dbg.commit.revealed).toEqual([{ id: "F-smoking", stage: "vague" }]);
    expect(dbg.snapshot.facts["F-smoking"]?.stage).toBe("vague");
    expect(dbg.latency.firstAudioMs).toBeGreaterThan(0);
  });

  it("student mode: no turn_debug and no snapshot anywhere", async () => {
    const { enc, states } = setup({ debug: false, allowDebug: true });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    enc.control({ type: "end_session" });
    expect(states().some((e) => e.type === "turn_debug")).toBe(false);
    expect(states().at(-1)).toEqual({ type: "session_ended", reason: "user" });
  });

  it("allowDebug false wins over debug true and over set_debug", async () => {
    const { enc, states } = setup({ debug: true, allowDebug: false });
    expect(enc.debug).toBe(false);
    enc.control({ type: "set_debug", debug: true });
    expect(enc.debug).toBe(false);
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    enc.end("user");
    expect(states().some((e) => e.type === "turn_debug")).toBe(false);
    expect(states().at(-1)).not.toHaveProperty("snapshot");
  });

  it("set_debug toggles tutor data when allowed; snapshot in session_ended only with debug on", async () => {
    const { enc, states } = setup({ debug: false, allowDebug: true });
    await hear(enc, await enc.open());
    enc.control({ type: "set_debug", debug: true });
    await hear(enc, await enc.turn("Do you smoke?"));
    expect(states().filter((e) => e.type === "turn_debug")).toHaveLength(1);
    enc.end("user");
    expect(states().at(-1)).toMatchObject({ type: "session_ended", reason: "user", snapshot: { turn: 1 } });
  });

  it("set_debug off mid-session stops turn_debug and the snapshot; on again resumes it (#129)", async () => {
    const { enc, states } = setup({ debug: true, allowDebug: true });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    const before = states().filter((e) => e.type === "turn_debug").length;
    enc.control({ type: "set_debug", debug: false });
    expect(enc.debug).toBe(false);
    await hear(enc, await enc.turn("Any pain?"));
    expect(states().filter((e) => e.type === "turn_debug")).toHaveLength(before);
    enc.control({ type: "set_debug", debug: true });
    await hear(enc, await enc.turn("Any allergies?"));
    expect(states().filter((e) => e.type === "turn_debug")).toHaveLength(before + 1);
    enc.control({ type: "set_debug", debug: false });
    enc.end("user");
    expect(states().at(-1)).not.toHaveProperty("snapshot");
  });

  it("only state events carry no hidden data; turn_logged is a separate kind", async () => {
    const { enc, events } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    const stateJson = JSON.stringify(events.filter((e) => e.kind === "state"));
    expect(stateJson).not.toContain("F-smoking");
    expect(events.filter((e) => e.kind === "turn_logged")).toHaveLength(2);
  });

  it("end trigger: session_ended {end_trigger} after the commit's turn_logged, then turn() rejects", async () => {
    const { enc, events, states } = setup();
    await hear(enc, await enc.open());
    const r = await enc.turn("Thank you, that's all");
    expect(r.ending).toBe(true);
    expect(enc.ended).toBe(false);
    await hear(enc, r);
    expect(enc.ended).toBe(true);
    expect(events.at(-2)?.kind).toBe("turn_logged");
    expect(states().at(-1)).toEqual({ type: "session_ended", reason: "end_trigger" });
    enc.end("user");
    expect(states().filter((e) => e.type === "session_ended")).toHaveLength(1);
    await expect(enc.turn("One more thing")).rejects.toThrow(/ended/);
  });

  it("end() is idempotent and a throwing listener does not break the encounter", async () => {
    const { enc, states } = setup();
    enc.on(() => {
      throw new Error("boom");
    });
    const err = console.error;
    console.error = () => {};
    try {
      await hear(enc, await enc.open());
    } finally {
      console.error = err;
    }
    enc.end("timeout");
    enc.end("error");
    enc.control({ type: "end_session" });
    expect(states().filter((e) => e.type === "session_ended")).toEqual([{ type: "session_ended", reason: "timeout" }]);
  });

  it("close() closes the logger", async () => {
    const { enc, logger } = setup();
    await hear(enc, await enc.open());
    await enc.close();
    expect(logger.closed).toBe(true);
  });
});

describe("Encounter: turn log", () => {
  it("writes one schema-valid line per commit with latency.firstAudioMs (text mode)", async () => {
    const { enc, logger } = setup({ engineLabel: "engine@test" });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    expect(logger.lines).toHaveLength(2);
    for (const line of logger.lines) {
      expect(() => TurnLogLineSchema.parse(line)).not.toThrow();
      expect(line.latency.firstAudioMs).toBeGreaterThan(0);
    }
    // CM voice-change report: the TTS voice id is logged on every turn and is one value for the session.
    expect(new Set(logger.lines.map((l) => l.ttsVoice)).size).toBe(1);
    expect(logger.lines[0]?.ttsVoice).toBeTruthy();
    const [l0, l1] = logger.lines;
    expect(l0).toMatchObject({ turn: 0, student: "", engine: "engine@test", mode: "text" });
    expect(l0).not.toHaveProperty("pipeline");
    expect(l1).toMatchObject({
      turn: 1,
      student: "Do you smoke?",
      patientHeard: "Now and then.",
      released: [{ id: "F-smoking", toStage: "vague" }],
      revealed: [{ id: "F-smoking", stage: "vague" }],
      events: [],
    });
  });

  it("text mode latency: engine/stream marks present, >= 0 and monotone; hops consistent", async () => {
    const { enc, logger } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?", { t0: 1_764_300_000_000 }));
    for (const { latency } of logger.lines) {
      const marks = latency.marks!;
      expect(Object.keys(marks).sort()).toEqual(["brainStart", "firstAudio", "firstSentenceReady", "replyEnd"]);
      const ordered = TEXT_MARK_ORDER.flatMap((m) => (marks[m] === undefined ? [] : [marks[m]!]));
      expect(ordered.every((v) => v >= 0)).toBe(true);
      expect([...ordered].sort((a, b) => a - b)).toEqual(ordered);
      expect(latency.handoffMs).toBe(marks.brainStart);
      expect(latency.firstAudioMs).toBe(marks.firstAudio);
      expect(latency.totalMs).toBe(marks.replyEnd);
      expect(latency).not.toHaveProperty("ttsFirstAudioMs");
      expect(latency).not.toHaveProperty("sttMs");
    }
  });

  it("voice mode: transport marks merged, pipeline copied, firstAudioMs only from the transport", async () => {
    const { enc, logger } = setup({ mode: "voice", pipeline: "cascade" });
    const r0 = await enc.open();
    const t0 = await read(r0);
    await enc.commit(r0.replyId, { heardText: t0, interrupted: false });
    const r1 = await enc.turn("Do you smoke?");
    const t1 = await read(r1);
    await enc.commit(
      r1.replyId,
      { heardText: t1, interrupted: false },
      { latency: { marks: { eou: 150, transcriptFinal: 300, ttsRequest: 600, ttsFirstAudio: 850, firstAudio: 900 } } },
    );
    const [l0, l1] = logger.lines;
    expect(l0?.pipeline).toBe("cascade");
    expect(l0?.latency).not.toHaveProperty("firstAudioMs");
    expect(l1?.latency).toMatchObject({
      endpointingMs: 150,
      sttMs: 300,
      ttsFirstAudioMs: 250,
      firstAudioMs: 900,
    });
  });

  it("logs a placeholder result + reply_result_missing if the text stream was never consumed", async () => {
    const { enc, logger } = setup();
    const r = await enc.open();
    await enc.commit(r.replyId, { heardText: "Morning.", interrupted: true });
    expect(logger.lines[0]?.events).toContain("reply_result_missing");
    expect(logger.lines[0]?.patientHeard).toBe("Morning.");
  });

  it("unknown or repeated commits return an empty result and write nothing", async () => {
    const { enc, logger } = setup();
    const r = await enc.open();
    await hear(enc, r);
    const again = await enc.commit(r.replyId, { heardText: "x", interrupted: false });
    const unknown = await enc.commit("nope", { heardText: "x", interrupted: false });
    expect(again).toEqual({ revealed: [], iceRevealed: [], unheard: [] });
    expect(unknown).toEqual(again);
    expect(logger.lines).toHaveLength(1);
  });
});

describe("Encounter: engine log channel (T-CM12, #19)", () => {
  /**
   * Wrap the fake engine so every reply's `done` result carries extra fields.
   * @param engine Fake engine.
   * @param extra Fields merged into each ReplyResult.
   * @returns The wrapped engine.
   */
  function withResult(engine: PatientEngine, extra: Partial<ReplyResult>): PatientEngine {
    const wrap = async (p: Promise<PatientReply>): Promise<PatientReply> => {
      const r = await p;
      return { ...r, done: r.done.then((x) => ({ ...x, ...extra })) };
    };
    return new Proxy(engine, {
      get(target, prop, recv) {
        if (prop === "open") return (s?: AbortSignal) => wrap(target.open(s));
        if (prop === "respond") return (...a: Parameters<PatientEngine["respond"]>) => wrap(target.respond(...a));
        const v = Reflect.get(target, prop, recv);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
  }

  it("copies result.events and result.director; engine events come before transport events", async () => {
    const base = setup();
    const { enc, logger } = setup({
      engine: withResult(base.engine, { events: ["brain_fallback"], director: { source: "fallback" } }),
    });
    const r = await enc.open();
    await read(r);
    await enc.commit(r.replyId, { heardText: "x", interrupted: false }, { events: ["stt_empty"] });
    const line = logger.lines[0]!;
    expect(line.director).toEqual({ source: "fallback" });
    expect(line.events).toEqual(["brain_fallback", "stt_empty"]);
    expect(() => TurnLogLineSchema.parse(line)).not.toThrow();
  });

  it("#213: a filler passed with the commit lands in the turn log line (category, phrase, reason, startMs); none = no field", async () => {
    const { enc, logger } = setup();
    const r = await enc.open();
    await read(r);
    const filler = { category: "hesitant", phrase: "Um…", reason: "sensitive", startMs: 420 } as const;
    await enc.commit(r.replyId, { heardText: "x", interrupted: false }, { events: ["reaction_filler"], filler });
    expect(logger.lines[0]!.filler).toEqual(filler);
    expect(() => TurnLogLineSchema.parse(logger.lines[0])).not.toThrow();
    const again = setup();
    const r2 = await again.enc.open();
    await read(r2);
    await again.enc.commit(r2.replyId, { heardText: "x", interrupted: false });
    expect(again.logger.lines[0]!.filler).toBeUndefined();
  });

  it("merges commit-time engine events (CommitResult.events, MN on #19) after reply events, before transport events", async () => {
    const base = setup();
    const withReply = withResult(base.engine, { events: ["brain_fallback"] });
    const engine = new Proxy(withReply, {
      get(target, prop, recv) {
        if (prop === "commit")
          return (...a: Parameters<PatientEngine["commit"]>) => ({
            ...target.commit(...a),
            events: ["leak_suspect:F-x"],
          });
        const v = Reflect.get(target, prop, recv);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const { enc, logger } = setup({ engine });
    const r = await enc.open();
    await read(r);
    await enc.commit(r.replyId, { heardText: "x", interrupted: false }, { events: ["stt_empty"] });
    expect(logger.lines[0]!.events).toEqual(["brain_fallback", "leak_suspect:F-x", "stt_empty"]);
  });

  it("without events / director: no director key, events unchanged", async () => {
    const { enc, logger } = setup();
    await hear(enc, await enc.open());
    const line = logger.lines[0]!;
    expect(line).not.toHaveProperty("director");
    expect(line.events).toEqual([]);
    expect(() => TurnLogLineSchema.parse(line)).not.toThrow();
  });
});

describe("Encounter: pending commit rule", () => {
  it("missing commit → committed as interrupted with unknown heard text; the fact stays hidden", async () => {
    const { enc, engine, logger } = setup({ pendingCommitWaitMs: 20 });
    await hear(enc, await enc.open());
    const cut = await enc.turn("Do you smoke?");
    await read(cut);
    // no commit: typed input arrives while LiveKit has not reported what was heard
    const next = await enc.turn("Do you have any allergies?");
    expect(engine.snapshot().facts["F-smoking"]?.stage).toBe("hidden");
    const l1 = logger.lines[1]!;
    expect(l1).toMatchObject({ turn: 1, patientHeard: "", interrupted: true, revealed: [] });
    expect(l1.events).toContain("commit_missing");
    // the late commit is ignored and reported on the next line
    const late = await enc.commit(cut.replyId, { heardText: "Now and then.", interrupted: false });
    expect(late).toEqual({ revealed: [], iceRevealed: [], unheard: [] });
    expect(engine.snapshot().facts["F-smoking"]?.stage).toBe("hidden");
    await hear(enc, next);
    expect(logger.lines[2]?.events).toEqual(["late_commit"]);
  });

  it("a commit arriving within the wait is used as reported", async () => {
    const { enc, engine, logger } = setup({ pendingCommitWaitMs: 500 });
    await hear(enc, await enc.open());
    const r = await enc.turn("Do you smoke?");
    const text = await read(r);
    setTimeout(() => void enc.commit(r.replyId, { heardText: text, interrupted: false }), 10);
    await enc.turn("Any allergies?");
    expect(engine.snapshot().facts["F-smoking"]?.stage).toBe("vague");
    expect(logger.lines[1]?.events).not.toContain("commit_missing");
  });

  it("forced commit of a barge-in-aborted reply keeps the engine result (no reply_result_missing) (review, #5)", async () => {
    const { enc, logger } = setup({ pendingCommitWaitMs: 20 });
    await hear(enc, await enc.open());
    const ac = new AbortController();
    const r = await enc.turn("Does the pain spread anywhere?", { signal: ac.signal });
    for await (const _ of r.text) ac.abort();
    // no commit for the cut-off reply; the next typed turn forces it
    await enc.turn("Any allergies?");
    const l1 = logger.lines[1]!;
    expect(l1.events).toEqual(["commit_missing"]);
    expect(l1.patientRaw.length).toBeGreaterThan(0);
  });

  it("a failing forced commit does not cost the next turn (review, #5)", async () => {
    const { enc, engine } = setup({ pendingCommitWaitMs: 20 });
    await hear(enc, await enc.open());
    await read(await enc.turn("Do you smoke?"));
    const realCommit = engine.commit.bind(engine);
    // throws once (the Encounter's forced commit); the fake's own autocommit in respond() then succeeds
    engine.commit = () => {
      engine.commit = realCommit;
      throw new Error("engine commit failed");
    };
    const err = console.error;
    console.error = () => {};
    try {
      const next = await enc.turn("Any allergies?");
      expect(next.turn).toBe(2);
    } finally {
      console.error = err;
      engine.commit = realCommit;
    }
  });

  it("an aborted reply (barge-in) records no replyEnd / totalMs", async () => {
    const { enc, logger } = setup();
    await hear(enc, await enc.open());
    const ac = new AbortController();
    const r = await enc.turn("Does the pain spread anywhere?", { signal: ac.signal });
    let heard = "";
    for await (const d of r.text) {
      heard += d;
      ac.abort();
    }
    expect((await r.done).aborted).toBe(true);
    await enc.commit(r.replyId, { heardText: heard, interrupted: true });
    expect(logger.lines[1]?.latency).not.toHaveProperty("totalMs");
    expect(logger.lines[1]?.interrupted).toBe(true);
  });
});

describe("buildTurnLogLine", () => {
  it("maps engine results onto a schema-valid TurnLogLine", async () => {
    const engine = fakeEngineFactory.create({
      caseFile: CASE,
      personaId: "P-worrier",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "s1",
    });
    const reply = await engine.open();
    for await (const _ of reply.text);
    const result = await reply.done;
    const commit = engine.commit(reply.replyId, { heardText: result.clean, interrupted: false });
    const line = buildTurnLogLine({
      mode: "voice",
      engine: "engine@abc",
      pipeline: "realtime",
      models: { speaker: "gpt-x", stt: "stt-x", tts: "tts-x" },
      snapshot: engine.snapshot(),
      student: "",
      reply,
      result: { ...result, usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 3 } },
      spoken: { heardText: result.clean, interrupted: false },
      commit,
      latency: { analyzeMs: 0, planMs: 0, firstAudioMs: 800 },
      events: ["stt_empty"],
    });
    expect(TurnLogLineSchema.parse(line)).toBeTruthy();
    expect(line).toMatchObject({
      sessionId: "s1",
      personaId: "P-worrier",
      pipeline: "realtime",
      tokens: { speakerIn: 10, speakerOut: 5, speakerCached: 3 },
      events: ["stt_empty"],
      patientRaw: CASE.personas[1]!.opener,
    });
  });

  /** #218 review: the planned ICE ids are logged (`iceReleased`), also those the student did not hear (`iceRevealed`). */
  it("logs the plan's ICE ids as iceReleased, next to the heard iceRevealed", async () => {
    const engine = fakeEngineFactory.create({ caseFile: CASE, personaId: "P-worrier", llm: {} as LlmClient, config: { speakerModel: "none" }, sessionId: "s2" });
    const reply = await engine.open();
    for await (const _ of reply.text);
    const result = await reply.done;
    const ice = { id: "I-concern", type: "concern", text: "x", because: "t" } as const;
    const planned = { ...reply, plan: { ...reply.plan, iceReleases: [ice] } } as typeof reply;
    const args = {
      mode: "text" as const,
      engine: "engine@abc",
      models: { speaker: "gpt-x" },
      snapshot: engine.snapshot(),
      student: "",
      result,
      spoken: { heardText: "", interrupted: true },
      commit: { revealed: [], iceRevealed: [], unheard: ["I-concern" as const] },
      latency: { analyzeMs: 0, planMs: 0 },
    };
    const line = buildTurnLogLine({ ...args, reply: planned });
    expect(TurnLogLineSchema.parse(line)).toBeTruthy();
    expect(line.iceReleased).toEqual(["I-concern"]);
    expect(line.iceRevealed).toEqual([]);
    expect(buildTurnLogLine({ ...args, reply: { ...reply, plan: { ...reply.plan, iceReleases: [] } } }).iceReleased).toEqual([]);
  });
});

describe("external speaker (T-CM10, §5 0.1.14)", () => {
  /** Regression (#14): the Encounter dropped `PatientReply.speakerPrompt`, so a realtime transport had no prompt. */
  it("passes the engine's speakerPrompt through to the transport and omits it otherwise", async () => {
    const plain = setup();
    const r0 = await plain.enc.open();
    expect(r0).not.toHaveProperty("speakerPrompt");

    const engine = fakeEngineFactory.create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "ext-session",
    });
    const open = engine.open.bind(engine);
    engine.open = async (...a: Parameters<typeof open>) => ({ ...(await open(...a)), speakerPrompt: "Say exactly: hello" });
    const enc = createEncounter({
      engine,
      caseFile: CASE,
      logger: new MemoryLogger(),
      mode: "voice",
      debug: false,
      allowDebug: false,
      models: { speaker: "realtime:test" },
    });
    const r = await enc.open();
    expect(r.speakerPrompt).toBe("Say exactly: hello");
    for await (const _ of r.text);
  });
});

describe("Encounter: patient_body (T-LM1 #47, CONTRACTS §2 0.3.5 / §5 0.1.20)", () => {
  const PAIN_FELT = CASE.medical.facts.find((f) => f.id === "F-pain")?.body?.felt;
  const ARM_FELT = CASE.medical.facts.find((f) => f.id === "F-radiation")?.body?.felt;
  /** Every stage name; none may appear in a student-facing body event. */
  const STAGE_NAMES = ["hidden", "vague", "full", "untruth", "corrected"];

  /**
   * The angina case with extra `body` annotations for test-only facts (F-smoking has a vague stage, F-rest
   * shares the chest region with F-pain).
   * @returns A deep copy with the annotations.
   */
  function annotated(): MvpCaseFile {
    const c = structuredClone(CASE) as MvpCaseFile;
    const smoking = c.medical.facts.find((f) => f.id === "F-smoking")!;
    smoking.body = { region: "neck", felt: "I smoke" };
    const rest = c.medical.facts.find((f) => f.id === "F-rest")!;
    rest.body = { region: "chest", felt: "Only when I'm moving" };
    return c;
  }

  /**
   * The patient_body events emitted so far.
   * @param states State events of the session.
   * @returns Only the patient_body events.
   */
  const bodies = (states: VipStateEvent[]) =>
    states.flatMap((e) => (e.type === "patient_body" ? [e] : []));

  it("the repo case annotates F-pain (chest) and F-radiation (left_arm)", () => {
    expect(PAIN_FELT).toBeTruthy();
    expect(ARM_FELT).toBeTruthy();
  });

  it("a hidden fact never appears: no patient_body for the opener or an unrelated turn", async () => {
    const { enc, states } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you have any allergies?"));
    expect(bodies(states())).toEqual([]);
  });

  it("a fact revealed in full appears with exactly its felt text, in student mode (debug off)", async () => {
    const { enc, states } = setup();
    expect(enc.debug).toBe(false);
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you get chest pain?"));
    const points: BodyPoint[] = [{ region: "chest", felt: [PAIN_FELT!] }];
    expect(bodies(states())).toEqual([{ type: "patient_body", turn: 1, points }]);
    expect(states().some((e) => e.type === "turn_debug")).toBe(false);
  });

  it("an unchanged list is not re-sent; a new region extends the full list", async () => {
    const { enc, states } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you get chest pain?"));
    await hear(enc, await enc.turn("Do you smoke?"));
    await hear(enc, await enc.turn("Do you get chest pain?"));
    expect(bodies(states())).toHaveLength(1);
    await hear(enc, await enc.turn("Does it go into your arm?"));
    expect(bodies(states())).toHaveLength(2);
    expect(bodies(states())[1]).toEqual({
      type: "patient_body",
      turn: 4,
      points: [
        { region: "chest", felt: [PAIN_FELT!] },
        { region: "left_arm", felt: [ARM_FELT!] },
      ],
    });
  });

  it("a fact at stage vague does not appear; it appears once heard in full", async () => {
    const { enc, engine, states } = setup({ caseFile: annotated() });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you smoke?"));
    expect(engine.snapshot().facts["F-smoking"]?.stage).toBe("vague");
    expect(bodies(states())).toEqual([]);
    await hear(enc, await enc.turn("Do you smoke?"));
    expect(engine.snapshot().facts["F-smoking"]?.stage).toBe("full");
    expect(bodies(states())).toEqual([{ type: "patient_body", turn: 2, points: [{ region: "neck", felt: ["I smoke"] }] }]);
  });

  it("one point per region, felt texts in case-file order", async () => {
    const { enc, states } = setup({ caseFile: annotated() });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Does it happen at rest?"));
    await hear(enc, await enc.turn("Do you get chest pain?"));
    expect(bodies(states()).at(-1)?.points).toEqual([{ region: "chest", felt: [PAIN_FELT!, "Only when I'm moving"] }]);
  });

  it("an interrupted reply whose fact was not heard adds nothing", async () => {
    const { enc, engine, states } = setup();
    await hear(enc, await enc.open());
    const ac = new AbortController();
    const r = await enc.turn("Do you get chest pain?", { signal: ac.signal });
    let heard = "";
    for await (const d of r.text) {
      heard += d;
      ac.abort();
    }
    await enc.commit(r.replyId, { heardText: heard, interrupted: true });
    expect(engine.snapshot().facts["F-pain"]?.stage).toBe("hidden");
    expect(bodies(states())).toEqual([]);
  });

  it("a fact at stage untruth does not appear; it appears once corrected", async () => {
    const c = annotated();
    c.medical.facts.find((f) => f.id === "F-alcohol")!.body = { region: "abdomen", felt: "A bottle most evenings" };
    const { enc, engine, states } = setup({ caseFile: c });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you drink alcohol?"));
    expect(engine.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
    expect(bodies(states())).toEqual([]);
    await hear(enc, await enc.turn("Do you drink alcohol?"));
    expect(engine.snapshot().facts["F-alcohol"]?.stage).toBe("corrected");
    expect(bodies(states())).toEqual([
      { type: "patient_body", turn: 2, points: [{ region: "abdomen", felt: ["A bottle most evenings"] }] },
    ]);
  });

  it("a forced commit (no commit reported) adds nothing", async () => {
    const { enc, engine, states } = setup({ pendingCommitWaitMs: 5 });
    await hear(enc, await enc.open());
    await read(await enc.turn("Do you get chest pain?"));
    // no commit: the next turn forces it as interrupted with unknown heard text
    await hear(enc, await enc.turn("Any allergies?"));
    expect(engine.snapshot().facts["F-pain"]?.stage).toBe("hidden");
    expect(bodies(states())).toEqual([]);
  });

  it("the serialised event carries no fact id, stage name or truth text", async () => {
    const { enc, states } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you get chest pain?"));
    await hear(enc, await enc.turn("Does it go into your arm?"));
    const json = JSON.stringify(bodies(states()));
    expect(json).not.toBe("[]");
    expect(json).not.toContain("F-");
    for (const stage of STAGE_NAMES) expect(json).not.toContain(stage);
    for (const f of CASE.medical.facts) expect(json).not.toContain(f.truth);
  });

  it("tutor mode: the other events keep their order, patient_body follows turn_debug", async () => {
    const { enc, states } = setup({ debug: true, allowDebug: true });
    await hear(enc, await enc.open());
    const [started, ...rest] = fixtureStateTypes(FIXTURE_TEXT_OPEN_TURN);
    // case_debug (§2 0.3.7, #67) follows session_started in tutor mode
    expect(states().map((e) => e.type)).toEqual([started, "case_debug", ...rest, "turn_debug"]);
    const before = states().length;
    await hear(enc, await enc.turn("Do you get chest pain?"));
    expect(states().slice(before).map((e) => e.type)).toEqual(["patient_emotion", "turn_debug", "patient_body"]);
  });

  it("a case without the engine's persona does not break createEncounter (no body points then)", async () => {
    const engine = fakeEngineFactory.create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "lone",
    });
    const other = { ...structuredClone(CASE), personas: [structuredClone(CASE.personas[1]!)] } as MvpCaseFile;
    const { enc, states } = setup({ engine, caseFile: other });
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you get chest pain?"));
    expect(engine.snapshot().facts["F-pain"]?.stage).toBe("full");
    expect(bodies(states())).toEqual([]);
  });

  it("an end-trigger turn emits session_ended last", async () => {
    const { enc, states } = setup();
    await hear(enc, await enc.open());
    await hear(enc, await enc.turn("Do you get chest pain?"));
    await hear(enc, await enc.turn("Thank you, that's all"));
    expect(states().at(-1)?.type).toBe("session_ended");
    expect(bodies(states())).toHaveLength(1);
  });
});
