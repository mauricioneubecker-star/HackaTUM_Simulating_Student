/**
 * PatientAgent harness (review #3 of T-CM4, issue #3): drives `llmNode`, `ttsNode` and `onAssistantItem` directly on
 * a real `createEncounter` over the fake engine, with no LiveKit room. Chat contexts are real `llm.ChatContext`
 * objects; the session is a narrow stub (`connOptions.ttsConnOptions`, `tts`) and the TTS a small fake emitter.
 */
import { EventEmitter } from "node:events";
import { ReadableStream } from "node:stream/web";
import { llm, stt, tts as lkTts, USERDATA_TIMED_TRANSCRIPT, voice } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { createEncounter, createEngineFactory, findRepoRoot, loadEngineConfig } from "@vip/engine";
import type { Encounter, LlmClient, PatientEngine, PatientReply, TurnLogLine, TurnLogger, VipStateEvent } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PatientAgent, type TtsErrorEvent } from "../src/pipelines/cascade/PatientAgent.js";
import { usageMetricsHandler } from "../src/usageMetrics.js";
import type { TtsAdapter } from "../src/providers/index.js";

const CASE = loadRepoCase("angina-stable-001");
/** Fixed epoch for the injected clocks. */
const T = 1_764_300_000_000;

/** In-memory TurnLogger. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  /** @param line Line to keep. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @returns Resolves immediately. */
  async close(): Promise<void> {}
}

/** One recorded engine call. */
interface EngineCallRecord {
  kind: "open" | "respond";
  text?: string;
  signal?: AbortSignal;
  studentInterrupted?: boolean;
}

/**
 * Wrap the fake engine: records calls, counts concurrency and can hold calls at a gate.
 * @param inner The fake engine.
 * @param ignoreAbort When true a held call returns its reply even after its signal aborted (worst-case engine).
 * @returns The wrapped engine and controls.
 */
function wrapEngine(inner: PatientEngine, ignoreAbort: boolean) {
  const calls: EngineCallRecord[] = [];
  let gate: Promise<void> | undefined;
  let inFlight = 0;
  let maxInFlight = 0;
  /**
   * Wait at the gate (if closed) or until the signal aborts.
   * @param signal The call's signal.
   * @returns Resolves when the call may continue.
   */
  const pass = async (signal?: AbortSignal): Promise<void> => {
    if (gate) {
      const g = gate;
      await new Promise<void>((res) => {
        void g.then(res);
        if (!ignoreAbort) signal?.addEventListener("abort", () => res(), { once: true });
      });
    }
    if (!ignoreAbort && signal?.aborted) throw new DOMException("aborted", "AbortError");
  };
  /**
   * Run one engine call with bookkeeping.
   * @param rec Call record.
   * @param run The inner call.
   * @returns The reply.
   */
  const track = async (rec: EngineCallRecord, run: () => Promise<PatientReply>): Promise<PatientReply> => {
    calls.push(rec);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await pass(rec.signal);
      if (failure) {
        const f = failure;
        failure = undefined;
        throw f;
      }
      const reply = await run();
      if (textFailure) {
        const f = textFailure;
        textFailure = undefined;
        return { ...reply, text: failing(reply.text, f) };
      }
      const tg = textGate;
      return tg ? { ...reply, text: gated(reply.text, tg) } : reply;
    } finally {
      inFlight--;
    }
  };
  /** Error the next engine call throws after its gate (once). */
  let failure: Error | undefined;
  /** Error the next reply's text throws after its first delta (once). */
  let textFailure: Error | undefined;
  /** While set, reply text starts only once this resolves. */
  let textGate: Promise<void> | undefined;
  const engine: PatientEngine = {
    sessionId: inner.sessionId,
    caseId: inner.caseId,
    personaId: inner.personaId,
    profile: inner.profile,
    open: (signal) => track({ kind: "open", ...(signal ? { signal } : {}) }, () => inner.open(signal)),
    respond: (text, o) =>
      track(
        {
          kind: "respond",
          text,
          ...(o?.signal ? { signal: o.signal } : {}),
          ...(o?.studentInterrupted !== undefined ? { studentInterrupted: o.studentInterrupted } : {}),
        },
        () => inner.respond(text, o),
      ),
    commit: (id, s) => inner.commit(id, s),
    snapshot: () => inner.snapshot(),
  };
  return {
    engine,
    calls,
    maxInFlight: () => maxInFlight,
    /** @returns A function that opens the gate again. */
    hold: (): (() => void) => {
      let release!: () => void;
      gate = new Promise<void>((r) => (release = r));
      return () => {
        gate = undefined;
        release();
      };
    },
    /**
     * Make the next engine call throw (after its gate).
     * @param e The error.
     * @returns Nothing.
     */
    failNext: (e: Error): void => {
      failure = e;
    },
    /**
     * Make the next reply's text throw after its first delta (the engine call itself succeeds).
     * @param e The error.
     * @returns Nothing.
     */
    failTextNext: (e: Error): void => {
      textFailure = e;
    },
    /** @returns A function that lets held reply text flow (replies returned meanwhile start their text late). */
    holdText: (): (() => void) => {
      let release!: () => void;
      textGate = new Promise<void>((r) => (release = r));
      return () => {
        textGate = undefined;
        release();
      };
    },
  };
}

/**
 * Delay a reply's text until a gate opens.
 * @param src Reply text.
 * @param gate Resolves when the text may flow.
 * @returns The same deltas, starting after the gate.
 */
async function* gated(src: AsyncIterable<string>, gate: Promise<void>): AsyncIterable<string> {
  await gate;
  yield* src;
}

/**
 * Yield a reply's first delta, then throw.
 * @param src Reply text.
 * @param e The error to throw.
 * @returns The first delta, then the error.
 */
async function* failing(src: AsyncIterable<string>, e: Error): AsyncIterable<string> {
  for await (const d of src) {
    yield d;
    break;
  }
  throw e;
}

/** Stand-in for the OpenAI SDK 6.x `APIUserAbortError` (its `name` stays "Error", as in the SDK). */
class APIUserAbortError extends Error {
  /** Same message as the SDK. */
  constructor() {
    super("Request was aborted.");
  }
}

/**
 * Fake LiveKit TTS: two frames per stream; the clock advances 150 ms before the first frame. While `frameGate` is set,
 * streams wait there before their first frame; closing a stream during that wait ends it like an aborted OpenAI
 * request (stream `error` = APIUserAbortError, and the TTS emits a non-recoverable `tts_error`, as LiveKit 1.11 does).
 * With `abortAfterFirstFrame`, the next stream yields one frame and then ends by itself with that abort error (its
 * request was aborted from elsewhere, e.g. the session TTS was closed), without the consumer cancelling.
 */
class FakeTts extends EventEmitter {
  streams = 0;
  frameGate: Promise<void> | undefined;
  abortAfterFirstFrame = false;
  /** @param clock Shared test clock. */
  constructor(private readonly clock: { t: number }) {
    super();
  }
  /** @returns A minimal SynthesizeStream stand-in. */
  stream() {
    this.streams++;
    const clock = this.clock;
    const gate = this.frameGate;
    const abortAfterFirst = this.abortAfterFirstFrame;
    this.abortAfterFirstFrame = false;
    let closed = false;
    let wake!: () => void;
    const closedP = new Promise<void>((r) => (wake = r));
    const tts = this;
    const s = {
      error: null as Error | null,
      /** @returns Nothing. */
      updateInputStream(): void {},
      /** @returns Nothing. */
      close(): void {
        closed = true;
        wake();
      },
      /** @returns Frames, then END_OF_STREAM. */
      async *[Symbol.asyncIterator]() {
        if (gate) await Promise.race([gate, closedP]);
        if (closed) {
          s.error = new APIUserAbortError();
          tts.emit("error", { type: "tts_error", timestamp: 0, label: "fake", error: s.error, recoverable: false });
          return;
        }
        clock.t += 150;
        yield { frame: "f1" };
        if (abortAfterFirst) {
          s.error = new APIUserAbortError();
          return;
        }
        yield { frame: "f2" };
        yield lkTts.SynthesizeStream.END_OF_STREAM;
      },
    };
    return s;
  }
}

/**
 * Build agent + Encounter + fakes.
 * @param o `ignoreAbort` for the engine wrapper; the Encounter's `pendingCommitWaitMs` (default 20); `engine`
 *   replaces the fake engine (e.g. the real one).
 * @returns Everything the tests drive or inspect.
 */
function setup(o: { ignoreAbort?: boolean; pendingCommitWaitMs?: number; engine?: PatientEngine; adapter?: (fake: unknown) => TtsAdapter; perSentenceTts?: boolean; sttJunkFilter?: boolean; avatarCues?: boolean } = {}) {
  const clock = { t: T };
  const inner =
    o.engine ??
    fakeEngineFactory.create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "harness-session",
    });
  const wrapped = wrapEngine(inner, o.ignoreAbort ?? false);
  const logger = new MemoryLogger();
  const enc: Encounter = createEncounter({
    engine: wrapped.engine,
    caseFile: CASE,
    logger,
    mode: "voice",
    debug: false,
    allowDebug: false,
    models: { speaker: "template" },
    pendingCommitWaitMs: o.pendingCommitWaitMs ?? 20,
    now: () => clock.t,
  });
  const states: VipStateEvent[] = [];
  enc.on((e) => {
    if (e.kind === "state") states.push(e.event);
  });
  const published: VipStateEvent[] = [];
  const fakeTts = new FakeTts(clock);
  const sessionTts = new FakeTts(clock);
  const adapter: TtsAdapter = o.adapter?.(fakeTts) ?? { forReply: () => fakeTts as unknown as lkTts.TTS };
  const logs: string[] = [];
  const ttsErrors: TtsErrorEvent[] = [];
  const ttsMetrics: unknown[] = [];
  const agent = new PatientAgent({
    encounter: enc,
    profile: wrapped.engine.profile,
    tts: adapter,
    perSentenceTts: o.perSentenceTts ?? false,
    ...(o.sttJunkFilter !== undefined ? { sttJunkFilter: o.sttJunkFilter } : {}),
    ...(o.avatarCues ? { avatarCues: true } : {}),
    log: (l) => logs.push(l),
    onTtsError: (e) => ttsErrors.push(e),
    onTtsMetrics: (m) => ttsMetrics.push(m),
    publish: (e) => published.push(e),
    now: () => clock.t,
  });
  Object.defineProperty(agent, "session", { value: { connOptions: { ttsConnOptions: {} }, tts: sessionTts } });
  return { agent, enc, logger, clock, logs, ttsErrors, ttsMetrics, fakeTts, sessionTts, states, published, ...wrapped };
}

/** One chat message for a context. */
interface Msg {
  role: "user" | "assistant";
  text: string;
  id: string;
  interrupted?: boolean;
  metrics?: llm.MetricsReport;
}

/**
 * Build a real ChatContext.
 * @param msgs Messages, oldest first.
 * @returns The context.
 */
function chat(...msgs: Msg[]): llm.ChatContext {
  const c = llm.ChatContext.empty();
  msgs.forEach((m, i) =>
    c.addMessage({
      role: m.role,
      content: m.text,
      id: m.id,
      createdAt: i + 1,
      ...(m.interrupted ? { interrupted: true } : {}),
      ...(m.metrics ? { metrics: m.metrics } : {}),
    }),
  );
  return c;
}

/**
 * Read a text stream to the end.
 * @param s Stream (or null).
 * @returns The text.
 */
async function readAll(s: ReadableStream<string> | null): Promise<string> {
  if (!s) throw new Error("no stream");
  let out = "";
  for await (const d of s) out += d;
  return out;
}

/**
 * Wait for a condition, polling.
 * @param cond Condition.
 * @param ms Max wait.
 * @returns Resolves when true; rejects on timeout.
 */
async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * Play the opener through llmNode, ttsNode and the assistant item.
 * @param h Harness.
 * @returns The opener text.
 */
async function playOpener(h: ReturnType<typeof setup>): Promise<string> {
  const text = await readAll(await h.agent.llmNode(chat()));
  await h.agent.onAssistantItem({ textContent: text, interrupted: false });
  return text;
}

describe("PatientAgent (review #3)", () => {
  it("review #3: llmNode makes exactly one engine call per turn and ignores the same item seen twice", async () => {
    const h = setup();
    await playOpener(h);
    const ctx = chat({ role: "user", text: "Do you smoke?", id: "u1" });
    const text = await readAll(await h.agent.llmNode(ctx));
    expect(text.length).toBeGreaterThan(0);
    expect(await h.agent.llmNode(ctx)).toBeNull();
    expect(h.calls.filter((c) => c.kind === "respond")).toHaveLength(1);
    await h.agent.onAssistantItem({ textContent: text, interrupted: false });
    await h.agent.onAssistantItem({ textContent: text, interrupted: false });
    expect(h.logger.lines.map((l) => l.student)).toEqual(["", "Do you smoke?"]);
    expect(h.logs.some((l) => l.includes("without a waiting reply"))).toBe(true);
  });

  it("review #3: llmNode returns its stream before the engine call finishes; cancel during the call aborts it", async () => {
    const h = setup();
    await playOpener(h);
    const release = h.hold();
    const ctx = chat({ role: "user", text: "Do you smoke?", id: "u1" });
    const stream = await h.agent.llmNode(ctx); // resolves although the engine is held
    expect(stream).not.toBeNull();
    await until(() => h.calls.length === 2);
    await stream!.cancel();
    expect(h.calls[1]?.signal?.aborted).toBe(true);
    release();
    // Not answered: the same item is asked again on the next llmNode.
    await readAll(await h.agent.llmNode(ctx));
    expect(h.calls.filter((c) => c.kind === "respond")).toHaveLength(2);
  });

  it("review #3: cancel after the engine call aborts the reply; cancel after the end does not", async () => {
    const h = setup();
    await playOpener(h);
    const s1 = (await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })))!;
    const reader = s1.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    await reader.cancel(); // must not hang (review #3, finding 7)
    expect(h.calls[1]?.signal?.aborted).toBe(true);
    await h.agent.onAssistantItem({ textContent: first.value, interrupted: true });
    expect(h.logger.lines.at(-1)).toMatchObject({ student: "Do you smoke?", interrupted: true, patientHeard: (first.value ?? "").trim() }); // the Encounter trims patientHeard (#49)

    const s2 = (await h.agent.llmNode(
      chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
    ))!;
    await readAll(s2);
    await s2.cancel(); // LiveKit always cancels the node's stream in its finally
    expect(h.calls[2]?.signal?.aborted).toBe(false);
  });

  it("review #3: overlapping llmNode calls run one at a time and leave exactly one pending reply", async () => {
    const h = setup({ ignoreAbort: true });
    await playOpener(h);
    const release = h.hold();
    const sA = await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" }));
    await until(() => h.calls.length === 2);
    const sB = await h.agent.llmNode(
      chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
    );
    expect(h.calls[1]?.signal?.aborted).toBe(true); // A aborted by B
    expect(h.calls).toHaveLength(2); // B waits for A to settle
    release();
    expect(await readAll(sA)).toBe(""); // A's late reply is not spoken
    const textB = await readAll(sB);
    expect(h.maxInFlight()).toBe(1);
    expect(h.calls.map((c) => c.text)).toEqual([undefined, "Do you smoke?", "Any chest pain?"]);
    // re-review #3: A's late reply was committed at once as aborted (not via commit_missing); B is the only pending reply.
    expect(h.logger.lines.at(-1)).toMatchObject({ student: "Do you smoke?", interrupted: true, patientHeard: "" });
    expect(h.logger.lines.at(-1)?.events).toContain("reply_aborted");
    expect(h.logger.lines.at(-1)?.events).not.toContain("commit_missing");
    expect(h.enc.pendingReplyId).toBeDefined();
    await h.agent.onAssistantItem({ textContent: textB, interrupted: false });
    expect(h.enc.pendingReplyId).toBeUndefined();
    expect(h.logger.lines.map((l) => l.student)).toEqual(["", "Do you smoke?", "Any chest pain?"]);
    expect(h.logger.lines.at(-1)?.events).not.toContain("commit_missing");
  });

  it("review #3 / re-review #3: a third llmNode aborts the queued second one; its message is sent with the third", async () => {
    const h = setup({ ignoreAbort: true });
    await playOpener(h);
    const release = h.hold();
    const u1 = { role: "user", text: "Do you smoke?", id: "u1" } as const;
    const u2 = { role: "user", text: "Any chest pain?", id: "u2" } as const;
    const u3 = { role: "user", text: "Do you drink alcohol?", id: "u3" } as const;
    const sA = await h.agent.llmNode(chat(u1));
    await until(() => h.calls.length === 2);
    const sB = await h.agent.llmNode(chat(u1, u2));
    const sC = await h.agent.llmNode(chat(u1, u2, u3));
    release();
    expect(await readAll(sA)).toBe("");
    expect(await readAll(sB)).toBe("");
    const textC = await readAll(sC);
    // u2 never reached the engine, so it is not lost: it goes along with u3 (u1 reached it and is not repeated).
    const merged = "Any chest pain? Do you drink alcohol?";
    expect(h.calls.map((c) => c.text)).toEqual([undefined, "Do you smoke?", merged]);
    expect(h.maxInFlight()).toBe(1);
    await h.agent.onAssistantItem({ textContent: textC, interrupted: false });
    expect(h.logger.lines.map((l) => l.student)).toEqual(["", "Do you smoke?", merged]);
  });

  it("review #3: a late assistant item after a typed interruption still commits the right reply", async () => {
    const h = setup();
    await playOpener(h);
    const s1 = (await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })))!;
    const r1 = s1.getReader();
    const part = (await r1.read()).value as string;
    await r1.cancel();
    // Typed barge-in: the next llmNode starts before LiveKit added the cut-off assistant item.
    h.agent.noteUserTurnStarted(true);
    const s2 = await h.agent.llmNode(
      chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
    );
    await h.agent.onAssistantItem({ textContent: part, interrupted: true });
    const text2 = await readAll(s2);
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const [, l1, l2] = h.logger.lines;
    expect(l1).toMatchObject({ student: "Do you smoke?", patientHeard: part.trim(), interrupted: true }); // trimmed (#49)
    expect(l1?.events).not.toContain("commit_missing");
    expect(l2).toMatchObject({ student: "Any chest pain?", interrupted: false });
    // studentInterrupted comes from the agent state at the user turn, not from the copied chat context.
    expect(h.calls[2]?.studentInterrupted).toBe(true);
  });

  it("review #3: studentInterrupted resets once a reply was fully heard", async () => {
    const h = setup();
    await playOpener(h);
    h.agent.noteUserTurnStarted(true); // noise while the patient spoke ...
    await h.agent.onAssistantItem({ textContent: "", interrupted: false }); // ... but the reply was fully heard
    await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    expect(h.calls[1]?.studentInterrupted).toBe(false);
  });

  it("review #3: t0 from the user message metrics and per-reply latency marks reach commit", async () => {
    const h = setup();
    await playOpener(h);
    const stopped = T + 10_000;
    h.clock.t = stopped + 500; // llmNode / engine call 500 ms after the student stopped speaking
    const ctx = chat({
      role: "user",
      text: "Do you smoke?",
      id: "u1",
      metrics: { stoppedSpeakingAt: stopped / 1000, endOfTurnDelay: 0.3, transcriptionDelay: 0.2 },
    });
    const text = await readAll(await h.agent.llmNode(ctx));
    h.clock.t = stopped + 1000;
    const audio = await h.agent.ttsNode(new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) }));
    for await (const _ of audio!) {
      /* drain frames */
    }
    h.agent.noteAgentSpeaking(stopped + 1400);
    // Marks of the NEXT turn must not land in this one (typed turn starts before this commit).
    const s2 = await h.agent.llmNode(
      chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
    );
    await h.agent.onAssistantItem({ textContent: text, interrupted: false });
    const lat = h.logger.lines.at(-1)?.latency;
    expect(lat?.marks).toMatchObject({ eou: 300, transcriptFinal: 200, ttsRequest: 1000, ttsFirstAudio: 1150, firstAudio: 1400 });
    expect(lat?.handoffMs).toBe(500);
    expect(lat?.ttsFirstAudioMs).toBe(150);
    await readAll(s2);
  });

  it("review #3: llmNode returns null after the encounter ended", async () => {
    const h = setup();
    await playOpener(h);
    h.enc.end("user");
    expect(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" }))).toBeNull();
    expect(h.calls).toHaveLength(1);
  });

  it("review #3: errors of a per-reply TTS are routed once per instance; the session TTS is left to LiveKit", async () => {
    const h = setup();
    const text = await readAll(await h.agent.llmNode(chat()));
    for (let i = 0; i < 2; i++) {
      const audio = await h.agent.ttsNode(new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) }));
      for await (const _ of audio!) {
        /* drain */
      }
    }
    const err: TtsErrorEvent = { type: "tts_error", timestamp: 0, label: "fake", error: new Error("boom"), recoverable: false };
    h.fakeTts.emit("error", err);
    expect(h.ttsErrors).toEqual([err]);
    expect(h.logs.some((l) => l.includes("tts error") && l.includes("boom"))).toBe(true);
    expect(h.sessionTts.listenerCount("error")).toBe(0);
  });
});

describe("PatientAgent (re-review #3)", () => {
  /** Pending-commit wait long enough that hitting it fails the elapsed-time checks below. */
  const LONG_WAIT_MS = 3000;

  it("re-review #3: a reply that arrives after its abort is committed at once; the next turn does not wait", async () => {
    const h = setup({ ignoreAbort: true, pendingCommitWaitMs: LONG_WAIT_MS });
    await playOpener(h);
    const release = h.hold();
    const sA = await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" }));
    await until(() => h.calls.length === 2);
    const sB = await h.agent.llmNode(
      chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
    );
    const started = performance.now();
    release();
    expect(await readAll(sA)).toBe("");
    await readAll(sB);
    expect(performance.now() - started).toBeLessThan(1000);
    const lineA = h.logger.lines.find((l) => l.student === "Do you smoke?");
    expect(lineA?.events).toContain("reply_aborted");
    expect(lineA?.events).not.toContain("commit_missing");
  });

  it("re-review #3: a reply cancelled before any text was forwarded is committed at once; the next turn does not wait", async () => {
    const h = setup({ pendingCommitWaitMs: LONG_WAIT_MS });
    await playOpener(h);
    const releaseText = h.holdText();
    const u1 = { role: "user", text: "Do you smoke?", id: "u1" } as const;
    const s1 = (await h.agent.llmNode(chat(u1)))!;
    await until(() => h.enc.pendingReplyId !== undefined);
    await new Promise((r) => setTimeout(r, 20)); // the engine call returned; the stream waits for the first text
    await s1.cancel();
    releaseText();
    const started = performance.now();
    const text2 = await readAll(await h.agent.llmNode(chat(u1, { role: "user", text: "Any chest pain?", id: "u2" })));
    expect(performance.now() - started).toBeLessThan(1000);
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const [, l1, l2] = h.logger.lines;
    expect(l1).toMatchObject({ student: "Do you smoke?", interrupted: true, patientHeard: "" });
    expect(l1?.events).toContain("reply_aborted");
    expect(l1?.events).not.toContain("commit_missing");
    expect(l2).toMatchObject({ student: "Any chest pain?", interrupted: false });
    expect(h.logs.some((l) => l.includes("without a waiting reply"))).toBe(false);
  });

  it("re-review #3: a failing engine call ends the stream cleanly with a recoverable error event", async () => {
    const h = setup();
    await playOpener(h);
    h.failNext(new Error("engine down"));
    const ctx = chat({ role: "user", text: "Do you smoke?", id: "u1" });
    expect(await readAll(await h.agent.llmNode(ctx))).toBe("");
    expect(h.published).toEqual([{ type: "error", message: expect.any(String), recoverable: true }]);
    expect(h.logs.some((l) => l.includes("engine call failed") && l.includes("engine down"))).toBe(true);
    // The patient is not stuck: the next request is answered.
    expect((await readAll(await h.agent.llmNode(ctx))).length).toBeGreaterThan(0);
  });

  it("re-review #3: an engine call failing after the encounter ended gives no reply and no error event", async () => {
    const h = setup();
    await playOpener(h);
    const release = h.hold();
    h.failNext(new Error("Encounter harness-session has ended"));
    const s = await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" }));
    await until(() => h.calls.length === 2);
    h.enc.end("user");
    release();
    expect(await readAll(s)).toBe("");
    expect(h.published).toEqual([]);
    expect(h.logs.some((l) => l.includes("engine call failed"))).toBe(false);
  });

  it("re-review #3: an opener aborted inside engine.open is never opened twice", async () => {
    const h = setup();
    const release = h.hold();
    const s0 = (await h.agent.llmNode(chat()))!;
    await until(() => h.calls.length === 1);
    await s0.cancel(); // the held engine.open throws AbortError
    release();
    expect(await h.agent.llmNode(chat())).toBeNull();
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    expect(text.length).toBeGreaterThan(0);
    expect(h.calls.map((c) => c.kind)).toEqual(["open", "respond"]);
    expect(h.states.filter((e) => e.type === "session_started")).toHaveLength(1);
  });

  it("re-review #3: a typed barge-in flag survives when the call that consumed it is aborted", async () => {
    const h = setup();
    await playOpener(h);
    h.agent.noteUserTurnStarted(true);
    const release = h.hold();
    const s1 = (await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })))!;
    await until(() => h.calls.length === 2);
    expect(h.calls[1]?.studentInterrupted).toBe(true);
    await s1.cancel();
    release();
    await readAll(
      await h.agent.llmNode(
        chat({ role: "user", text: "Do you smoke?", id: "u1" }, { role: "user", text: "Any chest pain?", id: "u2" }),
      ),
    );
    expect(h.calls[2]).toMatchObject({ text: "Any chest pain?", studentInterrupted: true });
  });
});

describe("PatientAgent: aborts are not errors (#3, live voice test)", () => {
  /** Pending-commit wait long enough that hitting it fails the elapsed-time checks below. */
  const LONG_WAIT_MS = 3000;

  /**
   * A text stream holding one chunk.
   * @param text The text.
   * @returns The stream.
   */
  const textStream = (text: string) => new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) });

  it("#3: a reply whose TTS request is aborted by a barge-in before its first frame commits as interrupted; no error, the next turn works", async () => {
    const h = setup({ pendingCommitWaitMs: LONG_WAIT_MS });
    await playOpener(h);
    h.fakeTts.frameGate = new Promise<void>(() => {}); // the TTS has not produced audio yet
    const u1 = { role: "user", text: "Haha", id: "u1" } as const;
    const text1 = await readAll(await h.agent.llmNode(chat(u1))); // the reply text was generated in full
    expect(text1.length).toBeGreaterThan(0);
    const audio = (await h.agent.ttsNode(textStream(text1)))!;
    const reader = audio.getReader();
    const firstRead = reader.read();
    await reader.cancel(); // barge-in ("But"): LiveKit cancels the reply's audio; no frame was played
    expect((await firstRead).done).toBe(true);
    await until(() => h.logger.lines.length === 2);
    h.fakeTts.frameGate = undefined;
    // The next turn runs at once (no pending-commit wait) and is answered.
    const started = performance.now();
    const text2 = await readAll(await h.agent.llmNode(chat(u1, { role: "user", text: "But my chest hurts.", id: "u2" })));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(text2.length).toBeGreaterThan(0);
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const [, l1, l2] = h.logger.lines;
    expect(l1).toMatchObject({ student: "Haha", interrupted: true, patientHeard: "" });
    expect(l1?.events).toContain("reply_aborted");
    expect(l1?.events).not.toContain("commit_missing");
    expect(l2).toMatchObject({ student: "But my chest hurts.", interrupted: false });
    // The aborted TTS request is neither logged nor published as an error.
    expect(h.ttsErrors).toEqual([]);
    expect(h.published).toEqual([]);
    expect(h.logs.filter((l) => l.includes("error") || l.includes("failed"))).toEqual([]);
  });

  it("#3: audio cancelled after its first frame is left to LiveKit's interrupted assistant item (no early commit)", async () => {
    const h = setup();
    await playOpener(h);
    const u1 = { role: "user", text: "Do you smoke?", id: "u1" } as const;
    const text1 = await readAll(await h.agent.llmNode(chat(u1)));
    const reader = (await h.agent.ttsNode(textStream(text1)))!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    expect(h.logger.lines).toHaveLength(1);
    await h.agent.onAssistantItem({ textContent: text1.slice(0, 5), interrupted: true });
    expect(h.logger.lines[1]).toMatchObject({ student: "Do you smoke?", interrupted: true, patientHeard: text1.slice(0, 5) });
    expect(h.logger.lines[1]?.events ?? []).not.toContain("reply_aborted");
  });

  it("#3: a per-reply TTS's real error is still routed; an abort error is not", () => {
    const h = setup();
    // Subscribe the agent to the per-reply TTS (any ttsNode call does).
    (h.agent as unknown as { watchTts(t: unknown): void }).watchTts(h.fakeTts);
    h.fakeTts.emit("error", { type: "tts_error", timestamp: 0, label: "fake", error: new APIUserAbortError(), recoverable: false });
    expect(h.ttsErrors).toEqual([]);
    const real = { type: "tts_error", timestamp: 0, label: "fake", error: new Error("429 quota"), recoverable: false };
    h.fakeTts.emit("error", real);
    expect(h.ttsErrors).toEqual([real]);
  });

  it("#153: metrics of per-reply / per-segment TTS instances are routed once each; the session TTS's are not", () => {
    const h = setup();
    const watch = (t: unknown) => (h.agent as unknown as { watchTts(t: unknown): void }).watchTts(t);
    const seg = Object.assign(new EventEmitter(), {});
    const tm = { type: "tts_metrics", charactersCount: 10, audioDurationMs: 1000 };
    watch(h.fakeTts); // forReply instance
    watch(h.fakeTts); // same instance again (cached adapter): still one listener
    watch(seg); // forSegment instance
    watch(h.sessionTts); // the session's own TTS: LiveKit already forwards it
    h.fakeTts.emit("metrics_collected", tm);
    seg.emit("metrics_collected", tm);
    h.sessionTts.emit("metrics_collected", tm);
    expect(h.ttsMetrics).toEqual([tm, tm]);
    // through the real usage mapping: exactly one gpt-4o-mini-tts entry per emitted metric
    const entries: unknown[] = [];
    const record = usageMetricsHandler({ record: (e) => void entries.push(e), flush: async () => {} }, { stt: "gpt-4o-transcribe", tts: "gpt-4o-mini-tts", realtime: "gpt-realtime" });
    for (const m of h.ttsMetrics) record(m as never);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ kind: "tts", model: "gpt-4o-mini-tts" });
  });

  it("#3: preemptive generation on the real engine: overlapping, aborted and interrupted replies never hit EngineBusyError", async () => {
    const cfg = loadEngineConfig(
      { SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "replay" },
      { repoRoot: findRepoRoot(import.meta.dirname) },
    );
    const real = createEngineFactory().create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: cfg,
      sessionId: "harness-real",
    });
    const h = setup({ engine: real, pendingCommitWaitMs: LONG_WAIT_MS });
    await playOpener(h);
    const u1 = { role: "user", text: "Haha", id: "u1" } as const;
    const u1b = { role: "user", text: "Haha 😂", id: "u1" } as const;
    // Preemptive generation on the first final transcript, then again on the extended one (llmNode twice, overlapping).
    const sA = await h.agent.llmNode(chat(u1));
    const sB = await h.agent.llmNode(chat(u1b));
    const [textA, textB] = await Promise.all([readAll(sA), readAll(sB)]);
    expect(textA).toBe("");
    expect(textB.length).toBeGreaterThan(0);
    // The student keeps talking before the first frame: the reply's audio is cancelled.
    h.fakeTts.frameGate = new Promise<void>(() => {});
    const reader = (await h.agent.ttsNode(textStream(textB)))!.getReader();
    const firstRead = reader.read();
    await reader.cancel();
    await firstRead;
    h.fakeTts.frameGate = undefined;
    // The next turns are answered by the real engine.
    const u2 = { role: "user", text: "But do you smoke?", id: "u2" } as const;
    const text2 = await readAll(await h.agent.llmNode(chat(u1b, u2)));
    expect(text2.length).toBeGreaterThan(0);
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const text3 = await readAll(await h.agent.llmNode(chat(u1b, u2, { role: "user", text: "How many a day?", id: "u3" })));
    expect(text3.length).toBeGreaterThan(0);
    expect(h.maxInFlight()).toBe(1);
    expect(h.logs.filter((l) => l.includes("engine call failed"))).toEqual([]);
    expect(h.published).toEqual([]);
    expect(h.logger.lines.flatMap((l) => l.events ?? [])).not.toContain("commit_missing");
  });
});

describe("PatientAgent: abort follow-ups (#3 review)", () => {
  /**
   * A text stream holding one chunk.
   * @param text The text.
   * @returns The stream.
   */
  const textStream = (text: string) => new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) });

  it("#3 review: an AbortError the engine raises in the reply text (not our abort) is logged and the text closes", async () => {
    const h = setup();
    await playOpener(h);
    h.failTextNext(new DOMException("released on commit", "AbortError"));
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    expect(text.length).toBeGreaterThan(0); // the first delta came through; the stream closed without throwing
    expect(h.logs.filter((l) => l.includes("reply text aborted by the engine") && l.includes("released on commit"))).toHaveLength(1);
    expect(h.published).toEqual([]);
  });

  it("#3 review: a reply text failing with a real error still errors the stream", async () => {
    const h = setup();
    await playOpener(h);
    h.failTextNext(new Error("speaker crashed"));
    await expect(readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })))).rejects.toThrow("speaker crashed");
    expect(h.logs.some((l) => l.includes("reply text aborted"))).toBe(false);
  });

  it("#3 review: a TTS stream that ends with APIUserAbortError on its own (no cancel) closes the audio, not errors it", async () => {
    const h = setup();
    await playOpener(h);
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    h.fakeTts.abortAfterFirstFrame = true; // e.g. the session TTS was closed mid-request
    const frames: unknown[] = [];
    for await (const f of (await h.agent.ttsNode(textStream(text)))!) frames.push(f);
    expect(frames).toEqual(["f1"]);
    expect(h.ttsErrors).toEqual([]);
    expect(h.logger.lines).toHaveLength(1); // no early commit: a frame was produced, LiveKit's item commits it
  });

  it("#3 review: a late item for a reply already committed as unspoken does not take the newest reply's commit", async () => {
    const h = setup();
    await playOpener(h);
    h.fakeTts.frameGate = new Promise<void>(() => {});
    const u1 = { role: "user", text: "Do you smoke?", id: "u1" } as const;
    const text1 = await readAll(await h.agent.llmNode(chat(u1)));
    const reader = (await h.agent.ttsNode(textStream(text1)))!.getReader();
    const firstRead = reader.read();
    await reader.cancel(); // committed as unspoken
    await firstRead;
    h.fakeTts.frameGate = undefined;
    const text2 = await readAll(await h.agent.llmNode(chat(u1, { role: "user", text: "Any chest pain?", id: "u2" })));
    expect(text2).not.toBe(text1);
    // A (hypothetical) late item carrying reply 1's text must not commit reply 2.
    await h.agent.onAssistantItem({ textContent: text1, interrupted: true });
    expect(h.logs.some((l) => l.includes("without a waiting reply"))).toBe(true);
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const l2 = h.logger.lines.find((l) => l.student === "Any chest pain?");
    expect(l2).toMatchObject({ interrupted: false });
    expect(l2?.events ?? []).not.toContain("commit_match_fallback");
  });
});


/**
 * A real 100 ms LiveKit audio frame (24 kHz mono, silence) tagged with an id in its userdata.
 * @param id Test id of the frame (`userdata.id`).
 * @returns The frame.
 */
function frameOf(id: string): AudioFrame {
  return new AudioFrame(new Int16Array(2400), 24_000, 1, 2400, { id });
}

/**
 * Test ids of frames (`userdata.id`, see {@link frameOf}).
 * @param frames Frames.
 * @returns Their ids.
 */
const idsOf = (frames: AudioFrame[]): unknown[] => frames.map((f) => f.userdata.id);

/** Fake per-sentence request (ChunkedStream stand-in): two frames "<text>#1", "<text>#2" once its gate opens. */
class FakeSynth {
  error: Error | undefined;
  closed = false;
  /** @param text Sentence. @param gate Resolves when the audio may flow. */
  constructor(
    readonly text: string,
    private readonly gate: Promise<void>,
  ) {}
  /** @returns Nothing. */
  close(): void {
    this.closed = true;
  }
  /** @returns The frames of this sentence (or none when closed first). */
  async *[Symbol.asyncIterator]() {
    await this.gate;
    if (this.closed) return;
    yield { frame: frameOf(`${this.text}#1`) };
    yield { frame: frameOf(`${this.text}#2`) };
  }
}

describe("PatientAgent: per-sentence TTS (#75 step 4)", () => {
  const textStream = (text: string) => new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) });
  type Seg = { text: string; tags: never[]; instructions?: string };
  const seg = (text: string, instructions?: string): Seg => ({ text, tags: [], ...(instructions ? { instructions } : {}) });
  /** @param segs Sentences. @returns An async iterable of them. */
  async function* segments(segs: Seg[]): AsyncIterable<Seg> {
    yield* segs;
  }

  /** Harness whose adapter has `forSegment`; sentence gates are opened by the tests. */
  function segSetup(perSentenceTts = true) {
    const gates = new Map<string, () => void>();
    const started: string[] = [];
    const synths: FakeSynth[] = [];
    const instructionsSeen: string[] = [];
    const segTts = Object.assign(new EventEmitter(), {
      synthesize(text: string): FakeSynth {
        started.push(text);
        const gate = new Promise<void>((r) => gates.set(text, r));
        const s = new FakeSynth(text, gate);
        synths.push(s);
        return s;
      },
    });
    const h = setup({
      perSentenceTts,
      adapter: (fake) => ({
        forReply: () => fake as lkTts.TTS,
        forSegment: (_r, instructions) => {
          instructionsSeen.push(instructions);
          return segTts as unknown as lkTts.TTS;
        },
      }),
    });
    return { h, gates, started, synths, instructionsSeen };
  }

  /** Generate a reply and attach `segs` to it; returns its text and the ttsNode frame reader. */
  async function startSegments(h: ReturnType<typeof setup>, segs: Seg[]) {
    await playOpener(h);
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    const current = (h.agent as unknown as { current: { segments?: AsyncIterable<Seg>; tts: { instructions: string } } }).current;
    current.segments = segments(segs);
    const audio = (await h.agent.ttsNode(textStream(text)))!;
    return { text, reader: audio.getReader(), baseInstructions: current.tts.instructions };
  }

  it("synthesizes sentences concurrently, emits frames in sentence order even if a later one finishes first, with per-sentence instructions", async () => {
    const { h, gates, started, instructionsSeen } = segSetup();
    const { reader, baseInstructions } = await startSegments(h, [seg("A.", "sad"), seg("B."), seg("C.", "calm")]);
    await until(() => started.length === 3); // prefetch: all requests started before any audio
    gates.get("C.")?.();
    gates.get("B.")?.();
    await new Promise((r) => setTimeout(r, 20));
    gates.get("A.")?.();
    const got: AudioFrame[] = [];
    for (let r = await reader.read(); !r.done; r = await reader.read()) got.push(r.value);
    expect(idsOf(got)).toEqual(["A.#1", "A.#2", "B.#1", "B.#2", "C.#1", "C.#2"]);
    expect(instructionsSeen).toEqual(["sad", baseInstructions, "calm"]);
    expect(h.fakeTts.streams).toBe(0); // the one-stream-per-reply path was not used
  });

  it("without segments, or with an adapter without forSegment, the per-reply path is used", async () => {
    const h1 = segSetup();
    await playOpener(h1.h);
    const t1 = await readAll(await h1.h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    const r1 = (await h1.h.agent.ttsNode(textStream(t1)))!.getReader(); // reply has no segments
    expect((await r1.read()).value).toBe("f1");
    expect(h1.h.fakeTts.streams).toBe(1);
    expect(h1.started).toEqual([]);

    const h3 = segSetup(false); // segments + forSegment, but TTS_PER_SENTENCE off (the default)
    const t3 = (await startSegments(h3.h, [seg("A.")])).reader;
    expect((await t3.read()).value).toBe("f1");
    expect(h3.h.fakeTts.streams).toBe(1);
    expect(h3.started).toEqual([]);

    const h2 = setup({ perSentenceTts: true }); // plain adapter: forReply only
    await playOpener(h2);
    const t2 = await readAll(await h2.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    (h2.agent as unknown as { current: { segments?: AsyncIterable<Seg> } }).current.segments = segments([seg("A.")]);
    const r2 = (await h2.agent.ttsNode(textStream(t2)))!.getReader();
    expect((await r2.read()).value).toBe("f1");
    expect(h2.fakeTts.streams).toBe(1);
  });

  it("cancel before the first frame commits the reply as unspoken and closes every in-flight sentence request", async () => {
    const { h, started, synths } = segSetup();
    const { reader } = await startSegments(h, [seg("A."), seg("B.")]);
    await until(() => started.length === 2);
    const firstRead = reader.read();
    await reader.cancel();
    await firstRead;
    await until(() => h.logger.lines.length === 2);
    expect(h.logger.lines[1]).toMatchObject({ interrupted: true, patientHeard: "" });
    expect(h.logger.lines[1]?.events).toContain("reply_aborted");
    expect(synths.every((s) => s.closed)).toBe(true);
    expect(h.ttsErrors).toEqual([]);
  });
});

/**
 * Model of what LiveKit 1.11 does with a reply's ttsNode audio when the session TTS reports aligned transcripts (it
 * does: the session TTS is a `tts.StreamAdapter`, `dist/tts/stream_adapter.js:23`). The transcription node is then
 * fed only from the frames' timed transcripts (`dist/voice/agent_activity.js:3118-3149`,
 * `dist/voice/generation.js:765-769`), and an assistant item (the commit's heard text) is added only if that text is
 * non-empty (`agent_activity.js:3313`, `:3348-3350`). On an interruption the heard text is the synchronized prefix;
 * modelled here at sentence granularity: the timed texts whose audio had started (LiveKit also paces the words inside
 * the last sentence).
 * @param audio The ttsNode output.
 * @param interruptAfterS Played seconds after which the student barges in (audio cancelled); none: plays to the end.
 * @returns The transcript LiveKit forwarded and the assistant item it would add (undefined: none).
 */
async function playLikeLiveKit(
  audio: ReadableStream<AudioFrame>,
  interruptAfterS?: number,
): Promise<{ transcript: string; item: { textContent: string; interrupted: boolean } | undefined }> {
  const reader = audio.getReader();
  const timed: voice.TimedString[] = [];
  let played = 0;
  let interrupted = false;
  for (;;) {
    if (interruptAfterS !== undefined && played >= interruptAfterS) {
      interrupted = true;
      await reader.cancel();
      break;
    }
    const r = await reader.read();
    if (r.done) break;
    const ts = r.value.userdata[USERDATA_TIMED_TRANSCRIPT];
    if (Array.isArray(ts)) for (const t of ts) if (voice.isTimedString(t)) timed.push(t);
    played += r.value.samplesPerChannel / r.value.sampleRate;
  }
  const transcript = timed.map((t) => t.text).join("");
  return { transcript, item: transcript ? { textContent: transcript, interrupted } : undefined };
}

describe("PatientAgent: per-sentence TTS keeps transcript and commit (#92)", () => {
  /**
   * Agent on the real engine (template Speaker, so `reply.segments` is real) whose adapter synthesizes every sentence
   * as two 100 ms frames at once.
   * @returns The harness.
   */
  function realSetup() {
    const cfg = loadEngineConfig(
      { SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "replay" },
      { repoRoot: findRepoRoot(import.meta.dirname) },
    );
    const real = createEngineFactory().create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: cfg,
      sessionId: "harness-92",
    });
    const sentences: string[] = [];
    const segTts = Object.assign(new EventEmitter(), {
      synthesize(text: string): FakeSynth {
        sentences.push(text);
        return new FakeSynth(text, Promise.resolve());
      },
    });
    const h = setup({
      engine: real,
      perSentenceTts: true,
      adapter: (fake) => ({ forReply: () => fake as lkTts.TTS, forSegment: () => segTts as unknown as lkTts.TTS }),
    });
    return { h, sentences };
  }

  /**
   * Run one reply through llmNode and ttsNode, played as LiveKit would (see {@link playLikeLiveKit}).
   * @param h Harness.
   * @param ctx Chat context of the turn.
   * @param interruptAfterS Barge-in after this many played seconds (none: heard in full).
   * @returns Generated text and what LiveKit forwarded.
   */
  async function playTurn(h: ReturnType<typeof setup>, ctx: llm.ChatContext, interruptAfterS?: number) {
    const text = await readAll(await h.agent.llmNode(ctx));
    const audio = (await h.agent.ttsNode(new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) })))!;
    h.agent.noteAgentSpeaking(h.clock.t + 300);
    const played = await playLikeLiveKit(audio, interruptAfterS);
    if (played.item) await h.agent.onAssistantItem(played.item);
    return { text, ...played };
  }

  it("#92: a reply synthesized per sentence reaches the transcript and is committed with its heard text, reveals and first audio", async () => {
    const { h, sentences } = realSetup();
    const opener = await playTurn(h, chat());
    expect(sentences.length).toBeGreaterThan(1); // really the per-sentence path
    expect(h.fakeTts.streams).toBe(0);
    expect(opener.transcript).toBe(opener.text); // sentences joined with their spaces
    const line = h.logger.lines[0];
    expect(line).toMatchObject({ patientHeard: opener.text, interrupted: false });
    expect(line?.revealed).toEqual([]); // #124: Frank's opener holds no fact (F-headache is a specific_question for him)
    expect(line?.latency.firstAudioMs).toBeDefined();
    expect(line?.events ?? []).not.toContain("commit_missing");
    // The next turn finds the commit done (no pending-commit wait).
    await playTurn(h, chat({ role: "user", text: "Do you smoke?", id: "u1" }));
    expect(h.logger.lines.flatMap((l) => l.events ?? [])).not.toContain("commit_missing");
    expect(h.logs).toEqual([]);
  });

  it("#92: a barge-in mid-reply commits only the sentences that were spoken", async () => {
    const { h } = realSetup();
    await playTurn(h, chat());
    // Reply: "It's like a tight band round my chest when I take the stairs.{F-pain} A few months now, maybe four … settles when I stop.{F-onset}"
    // Each sentence is 0.2 s of audio: the student cuts in once one sentence has played.
    const turn = await playTurn(h, chat({ role: "user", text: "When did the chest pain start?", id: "u1" }), 0.2);
    const spoken = "It's like a tight band round my chest when I take the stairs.";
    expect(turn.text.startsWith(spoken)).toBe(true);
    expect(turn.text.length).toBeGreaterThan(spoken.length);
    expect(turn.item).toEqual({ textContent: spoken, interrupted: true });
    const line = h.logger.lines[1];
    expect(line).toMatchObject({ patientHeard: spoken, interrupted: true });
    expect(line?.revealed.map((r) => r.id)).toEqual(["F-pain"]);
    expect(line?.events ?? []).not.toContain("commit_missing");
  });
});

describe("PatientAgent STT junk filter (#98)", () => {
  afterEach(() => vi.restoreAllMocks());

  /**
   * A final transcript event.
   * @param text Transcript.
   * @returns The event.
   */
  const final = (text: string): stt.SpeechEvent => ({
    type: stt.SpeechEventType.FINAL_TRANSCRIPT,
    alternatives: [{ text, language: "en" as stt.SpeechData["language"], startTime: 0, endTime: 0, confidence: 1 }],
  });

  /**
   * Run `sttNode` over LiveKit's default node stubbed to emit the given events.
   * @param h Harness.
   * @param events Events of the stubbed default node.
   * @returns The transcripts that passed.
   */
  async function runSttNode(h: ReturnType<typeof setup>, events: stt.SpeechEvent[]): Promise<string[]> {
    vi.spyOn(voice.Agent.default, "sttNode").mockResolvedValue(
      new ReadableStream<stt.SpeechEvent | string>({
        start(c) {
          for (const e of events) c.enqueue(e);
          c.close();
        },
      }),
    );
    const out = await h.agent.sttNode(new ReadableStream<AudioFrame>(), {});
    const texts: string[] = [];
    for await (const e of out!) texts.push(typeof e === "string" ? e : (e.alternatives?.[0]?.text ?? ""));
    return texts;
  }

  it("drops junk finals in sttNode, logs them and puts stt_dropped:<reason> on the next turn log line only", async () => {
    const h = setup();
    await playOpener(h);
    expect(await runSttNode(h, [final('");'), final("Any fever or cough?"), final("Uh")])).toEqual(["Any fever or cough?"]);
    expect(h.logs).toContain('stt_dropped:no_words "\\");"');
    expect(h.logs).toContain('stt_dropped:noise_only "Uh"');
    const u1 = { role: "user", text: "Any fever or cough?", id: "u1" } as const;
    const text1 = await readAll(await h.agent.llmNode(chat(u1)));
    await h.agent.onAssistantItem({ textContent: text1, interrupted: false });
    const u2 = { role: "user", text: "Do you smoke?", id: "u2" } as const;
    const text2 = await readAll(await h.agent.llmNode(chat(u1, u2)));
    await h.agent.onAssistantItem({ textContent: text2, interrupted: false });
    const [l1, l2] = [h.logger.lines[1], h.logger.lines[2]];
    expect(l1?.events).toEqual(expect.arrayContaining(["stt_dropped:no_words", "stt_dropped:noise_only"]));
    expect(l2?.events ?? []).not.toContain("stt_dropped:no_words");
    expect(h.calls.filter((c) => c.kind === "respond").map((c) => c.text)).toEqual(["Any fever or cough?", "Do you smoke?"]);
  });

  it("STT_JUNK_FILTER=0 (sttJunkFilter false) passes every transcript", async () => {
    const h = setup({ sttJunkFilter: false });
    expect(await runSttNode(h, [final('");'), final("Uh")])).toEqual(['");', "Uh"]);
    expect(h.logs.some((l) => l.startsWith("stt_dropped"))).toBe(false);
  });

  it("typed lk.chat input is never filtered: a junk-looking typed line still reaches the engine", async () => {
    const h = setup();
    await playOpener(h);
    await readAll(await h.agent.llmNode(chat({ role: "user", text: '");', id: "typed-1" })));
    expect(h.calls.filter((c) => c.kind === "respond").map((c) => c.text)).toEqual(['");']);
  });
});

describe("#93 CP2: Anam cue tags in the transcript", () => {
  /**
   * The fake engine with every turn's emotion replaced.
   * @param label Emotion label of each reply after the opener.
   * @param intensity Its intensity.
   * @returns An engine.
   */
  function engineWith(label: "warm" | "concerned" | "neutral", intensity: number): PatientEngine {
    const inner = fakeEngineFactory.create({ caseFile: CASE, personaId: "P-downplayer", llm: {} as LlmClient, config: { speakerModel: "none" }, sessionId: "cue" });
    return {
      sessionId: inner.sessionId,
      caseId: inner.caseId,
      personaId: inner.personaId,
      profile: inner.profile,
      open: (signal) => inner.open(signal),
      respond: async (text, o) => {
        const r = await inner.respond(text, o);
        return { ...r, plan: { ...r.plan, affect: { ...r.plan.affect, label, intensity } } };
      },
      commit: (id, s) => inner.commit(id, s),
      snapshot: () => inner.snapshot(),
    };
  }
  /**
   * Run the transcription node over some chunks.
   * @param agent The agent.
   * @param chunks Transcript chunks.
   * @returns The concatenated output.
   */
  async function transcribe(agent: PatientAgent, chunks: string[]): Promise<string> {
    const out = await agent.transcriptionNode(ReadableStream.from(chunks), {});
    let text = "";
    for await (const c of out ?? []) text += typeof c === "string" ? c : c.text;
    return text;
  }
  /**
   * Play the opener, then one student turn up to its reply text.
   * @param h Harness.
   * @returns The reply text.
   */
  async function oneTurn(h: ReturnType<typeof setup>): Promise<string> {
    await playOpener(h);
    return readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
  }

  it("off by default: the transcript passes unchanged (AVATAR=none behaviour)", async () => {
    const h = setup({ engine: engineWith("warm", 0.4) });
    await oneTurn(h);
    expect(await transcribe(h.agent, ["Now ", "and then."])).toBe("Now and then.");
  });

  it("on: the reply's emotion goes in front of the transcript as an Anam cue, never into the TTS text", async () => {
    const h = setup({ engine: engineWith("warm", 0.4), avatarCues: true });
    const text = await oneTurn(h);
    expect(text).not.toContain("[warm]"); // llmNode output = TTS input
    expect(await transcribe(h.agent, ["Now ", "and then."])).toBe("[warm] Now and then.");
  });

  it("on: neutral and faint moods send no cue (Anam ignores intensity)", async () => {
    for (const [label, intensity] of [["neutral", 0.9], ["concerned", 0.17]] as const) {
      const h = setup({ engine: engineWith(label, intensity), avatarCues: true });
      await oneTurn(h);
      expect(await transcribe(h.agent, ["Now and then."])).toBe("Now and then.");
    }
  });

  it("on: a barge-in while only the paced cue played adds no commit (as without the tag: no item)", async () => {
    const h = setup({ engine: engineWith("warm", 0.4), avatarCues: true });
    await oneTurn(h);
    const commit = vi.spyOn(h.enc, "commit");
    await h.agent.onAssistantItem({ textContent: "[warm]", interrupted: true });
    expect(commit).not.toHaveBeenCalled();
    expect(h.logs.join(" ")).toMatch(/only the avatar cue/);
  });

  it("on with per-sentence TTS (TTS_PER_SENTENCE=1): no sentence sent to the TTS carries the cue; one cue per reply transcript", async () => {
    const synthesized: string[] = [];
    const segTts = Object.assign(new EventEmitter(), {
      synthesize: (t: string) => (synthesized.push(t), new FakeSynth(t, Promise.resolve())),
    });
    const h = setup({
      engine: engineWith("warm", 0.4),
      avatarCues: true,
      perSentenceTts: true,
      adapter: (fake) => ({ forReply: () => fake as lkTts.TTS, forSegment: () => segTts as unknown as lkTts.TTS }),
    });
    const text = await oneTurn(h);
    const segs = [{ text: "It started a few months ago.", tags: [] }, { text: "Only on the stairs.", tags: [] }];
    (h.agent as unknown as { current: { segments?: AsyncIterable<unknown> } }).current.segments = (async function* () {
      yield* segs;
    })();
    const frames = (await h.agent.ttsNode(new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) })))!;
    for await (const f of frames) void f; // drain the per-sentence path
    expect(synthesized).toEqual(["It started a few months ago.", "Only on the stairs."]);
    expect(h.fakeTts.streams).toBe(0); // the per-sentence path ran, not the per-reply stream
    const out = await transcribe(h.agent, ["It started ", "a few months ago. ", "Only on the stairs."]);
    expect(out).toBe("[warm] It started a few months ago. Only on the stairs.");
  });

  it("on: the heard text is committed without the cue tag", async () => {
    const h = setup({ engine: engineWith("warm", 0.4), avatarCues: true });
    const text = await oneTurn(h);
    const commit = vi.spyOn(h.enc, "commit");
    await h.agent.onAssistantItem({ textContent: `[warm] ${text}`, interrupted: false });
    expect(commit).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ heardText: text }), expect.anything());
  });
});

describe("opener locks the microphone (2026-11-29)", () => {
  it("onEnter asks for a non-interruptible opener and drops the user turn heard during it", async () => {
    const h = setup();
    const calls: unknown[] = [];
    let done: (() => void) | undefined;
    let cleared = 0;
    Object.assign(h.agent.session, {
      generateReply: (o: unknown) => {
        calls.push(o);
        return { addDoneCallback: (cb: () => void) => (done = cb) };
      },
      clearUserTurn: () => cleared++,
    });
    await h.agent.onEnter();
    expect(calls).toEqual([{ allowInterruptions: false }]);
    expect(cleared).toBe(0); // not before the opener ended
    done?.();
    expect(cleared).toBe(1);
  });

  it("a failing clearUserTurn (session closing) is logged, not thrown", async () => {
    const h = setup();
    let done: (() => void) | undefined;
    Object.assign(h.agent.session, {
      generateReply: () => ({ addDoneCallback: (cb: () => void) => (done = cb) }),
      clearUserTurn: () => {
        throw new Error("not running");
      },
    });
    await h.agent.onEnter();
    expect(() => done?.()).not.toThrow();
    expect(h.logs.some((l) => l.includes("clearUserTurn failed"))).toBe(true);
  });
});

describe("#85 reaction first: a thinking sound before the reply", () => {
  /** A bank stub that always hands out one clip. */
  const bank = { next: () => ({ text: "Hm.", category: "hesitant", frames: [] }), passesGate: () => true };
  /** A completed user turn: "Do you smoke?" is a sensitive topic, so the rules pick a hesitant sound. */
  const msg = { textContent: "Do you smoke?", metrics: {} } as never;

  it("onUserTurnCompleted says the clip with its audio, interruptible, outside the chat context", async () => {
    const h = setup();
    const said: { text: string; opts: Record<string, unknown> }[] = [];
    (h.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    Object.assign(h.agent.session, { say: (text: string, opts: Record<string, unknown>) => said.push({ text, opts }) });
    await h.agent.onUserTurnCompleted(undefined as never, msg);
    expect(said).toHaveLength(1);
    expect(said[0]!.text).toBe("Hm.");
    expect(said[0]!.opts).toMatchObject({ allowInterruptions: true, addToChatCtx: false });
    expect(said[0]!.opts.audio).toBeDefined();
  });

  it("no sound without a bank", async () => {
    const plain = setup();
    const said: string[] = [];
    Object.assign(plain.agent.session, { say: (t: string) => said.push(t) });
    await plain.agent.onUserTurnCompleted(undefined as never, msg);
    expect(said).toEqual([]);
  });

  it("with the avatar on the sound plays too (Anam lip-syncs it)", async () => {
    const avatar = setup({ avatarCues: true });
    const said: string[] = [];
    (avatar.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    Object.assign(avatar.agent.session, { say: (t: string) => said.push(t) });
    await avatar.agent.onUserTurnCompleted(undefined as never, msg);
    expect(said).toEqual(["Hm."]);
  });
});

describe("#202 lead-in filler: prepended to the reply audio inside ttsNode", () => {
  const clip = { text: "Hm.", category: "hesitant", frames: [{ id: "fill1" }, { id: "fill2" }] };
  const bank = () => ({ nextCalls: 0, next() { this.nextCalls++; return clip; }, passesGate: () => true });
  const textStream = (text: string) => new ReadableStream<string>({ start: (c) => (c.enqueue(text), c.close()) });

  /** Agent in lead-in mode (short grace), real audio held back by `gate` if given. */
  async function leadIn(gate?: Promise<void>) {
    const h = setup();
    const b = bank();
    const said: string[] = [];
    Object.assign((h.agent as unknown as { opts: Record<string, unknown> }).opts, { fillers: b, fillerLeadInGraceMs: 20 });
    h.agent.setFillerMode("lead-in");
    Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
    await playOpener(h);
    if (gate) h.fakeTts.frameGate = gate;
    await h.agent.onUserTurnCompleted(undefined as never, { textContent: "Do you smoke?", metrics: {} } as never);
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    return { h, b, said, text };
  }

  it("slow real audio: filler frames first, then the real frames in order; no transcript on filler frames", async () => {
    let open!: () => void;
    const { h, b, text } = await leadIn(new Promise<void>((r) => (open = r)));
    const reader = (await h.agent.ttsNode(textStream(text)))!.getReader();
    setTimeout(open, 80);
    const got: unknown[] = [];
    for (let r = await reader.read(); !r.done; r = await reader.read()) got.push(r.value);
    expect(got).toEqual([clip.frames[0], clip.frames[1], "f1", "f2"]);
    expect(b.nextCalls).toBe(1);
    for (const f of clip.frames) expect((f as { userdata?: unknown }).userdata).toBeUndefined();
    expect((h.agent as unknown as { sttEvents: string[] }).sttEvents).toContain("reaction_filler");
  });

  it("fast real audio: no filler and the bank is not consulted", async () => {
    const { h, b, text } = await leadIn();
    const got: unknown[] = [];
    for await (const f of (await h.agent.ttsNode(textStream(text)))!) got.push(f);
    expect(got).toEqual(["f1", "f2"]);
    expect(b.nextCalls).toBe(0);
  });

  it("cancel during the filler stops cleanly and commits the reply as unspoken", async () => {
    const { h } = await leadIn(new Promise<void>(() => {}));
    const reader = (await h.agent.ttsNode(textStream("x")))!.getReader();
    expect((await reader.read()).value).toBe(clip.frames[0]);
    await reader.cancel();
    expect(h.logs.filter((l) => l.includes("failed"))).toEqual([]);
  });

  it("onUserTurnCompleted does not say anything in lead-in mode", async () => {
    const { h, said } = await leadIn();
    await h.agent.onUserTurnCompleted(undefined as never, { textContent: "Do you smoke?", metrics: {} } as never);
    expect(said).toEqual([]);
  });
});

describe("#213 filler choice and log", () => {
  const bank = {
    next: (category: string) => ({ text: `${category}-clip`, category, frames: [] }),
    passesGate: () => true,
  };
  const user = (text: string, metrics: Record<string, unknown> = {}) => ({ textContent: text, metrics }) as never;

  it("early mode: the category follows the topic, and the commit's turn log line carries the filler", async () => {
    const h = setup();
    (h.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    const said: string[] = [];
    Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
    await playOpener(h);
    const stopped = (T - 300) / 1000; // the injected clock reads T: the sound starts 300 ms after the student stopped
    await h.agent.onUserTurnCompleted(undefined as never, user("Do you smoke?", { stoppedSpeakingAt: stopped }));
    expect(said).toEqual(["hesitant-clip"]);
    const text = await readAll(await h.agent.llmNode(chat({ role: "user", text: "Do you smoke?", id: "u1" })));
    await h.agent.onAssistantItem({ textContent: text, interrupted: false });
    const line = h.logger.lines.at(-1) as { filler?: { category: string; phrase: string; reason: string; startMs: number }; events: string[] };
    expect(line.filler).toMatchObject({ category: "hesitant", phrase: "hesitant-clip", reason: "sensitive" });
    expect(line.filler!.startMs).toBe(300);
    expect(line.events).toContain("reaction_filler");
  });

  it("a greeting gets no sound, even slow; a slow non-social turn gets thinking (D-CM105)", async () => {
    const h = setup();
    (h.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    const said: string[] = [];
    Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
    await h.agent.onUserTurnCompleted(undefined as never, user("Hello, good morning", { endOfTurnDelay: 0.2 }));
    await h.agent.onUserTurnCompleted(undefined as never, user("Hello, good morning", { endOfTurnDelay: 3 }));
    expect(said).toEqual([]);
    await h.agent.onUserTurnCompleted(undefined as never, user("Where exactly is the pain", { endOfTurnDelay: 1.6 }));
    expect(said).toEqual(["thinking-clip"]);
  });

  it("at most 2 fillers in a row; a turn without one resets the count (D-CM105)", async () => {
    const h = setup();
    (h.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    const said: string[] = [];
    Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
    for (const t of ["Do you have allergies?", "Do you have a fever?", "Do you have a cough?"])
      await h.agent.onUserTurnCompleted(undefined as never, user(t));
    expect(said).toEqual(["quick-clip", "quick-clip"]);
    await h.agent.onUserTurnCompleted(undefined as never, user("Hello")); // none: resets
    await h.agent.onUserTurnCompleted(undefined as never, user("Do you have a rash?"));
    expect(said).toHaveLength(3);
  });

  it("mood is the zone against the persona baseline, not the absolute intensity (D-CM105)", async () => {
    const h = setup();
    const o = h.agent as unknown as { opts: { fillers: unknown; profile: { baselineAffect: Record<string, number> } }; current: unknown };
    o.opts.fillers = bank;
    const base = { anxiety: 0.6, irritation: 0.1, sadness: 0.1, pain: 0.1, embarrassment: 0.1 };
    o.opts.profile = { ...o.opts.profile, baselineAffect: { ...base, label: "concerned", intensity: 0.66 } } as never;
    const said: string[] = [];
    Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
    o.current = { emotion: { label: "concerned", intensity: 0.66 }, affect: base };
    await h.agent.onUserTurnCompleted(undefined as never, user("Do you smoke?"));
    o.current = { emotion: { label: "concerned", intensity: 0.56 }, affect: { ...base, embarrassment: 0.45 } };
    await h.agent.onUserTurnCompleted(undefined as never, user("Do you smoke?"));
    expect(said).toEqual(["hesitant-clip", "emotional-clip"]);
  });

  it("typed input gets no filler (the hook never runs) and a stale lead-in plan is not reused for it", async () => {
    const h = setup();
    (h.agent as unknown as { opts: Record<string, unknown> }).opts.fillers = bank;
    h.agent.setFillerMode("lead-in");
    await h.agent.onUserTurnCompleted(undefined as never, user("Do you smoke?"));
    // The next engine call is a different (typed) text: the plan must not apply to it.
    await readAll(await h.agent.llmNode(chat({ role: "user", text: "How old are you?", id: "u9" })));
    expect((h.agent as unknown as { activeFiller?: unknown }).activeFiller).toBeUndefined();
  });

  it("lie tell: the case opt-in decides whether a lie topic gets a hesitant sound", async () => {
    const lie = { lieTopics: new Set(["medication"]) };
    for (const [tell, expected] of [[true, "hesitant-clip"], [false, undefined]] as const) {
      const h = setup();
      Object.assign((h.agent as unknown as { opts: Record<string, unknown> }).opts, { fillers: bank, fillerCase: { ...lie, lieTell: tell } });
      const said: string[] = [];
      Object.assign(h.agent.session, { say: (t: string) => said.push(t) });
      await h.agent.onUserTurnCompleted(undefined as never, user("Do you take any medication?"));
      expect(said[0]).toBe(expected === undefined ? "quick-clip" : expected);
    }
  });
});
