/**
 * S1.2: text sessions over HTTP + SSE (fastify.inject, fake engine, in-memory log, fixed clock), plus two loopback
 * tests (T9 client abort, T10 client gone during body parsing). No network beyond 127.0.0.1.
 */
import { once } from "node:events";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FileCaseRepository } from "@vip/engine";
import type { ApiError, CreateSessionResponse, MvpCaseFile, PatientEngineFactory, TextTurnEvent, TextTurnRequest, TurnPlan } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { FIXTURE_TEXT_OPEN_TURN, FIXTURE_TEXT_STUDENT_TURN } from "@vip/shared/testing";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, collapse, gatedFactory, parseSse, testDeps, type MemoryLogger } from "./helpers.js";

const CASE_ID = "angina-stable-001";
const PERSONA = "P-downplayer";
const DEBUG_ENV = { ALLOW_DEBUG: "true" };

let caseFile: MvpCaseFile;
let app: FastifyInstance | undefined;

beforeAll(async () => {
  const found = await new FileCaseRepository(`${REPO_ROOT}/cases`).get(CASE_ID);
  if (!found) throw new Error(`case ${CASE_ID} missing`);
  caseFile = found;
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Build a server from test deps and keep it for afterEach.
 * @param over Same overrides as testDeps.
 * @returns The app and its in-memory turn log.
 */
async function start(over: Parameters<typeof testDeps>[0] = {}): Promise<{ app: FastifyInstance; log: MemoryLogger }> {
  const { deps, log } = testDeps(over);
  app = await buildServer(deps);
  return { app, log };
}

/**
 * Create a text session on the fixture case.
 * @param server App.
 * @param extra Extra body fields (e.g. debug).
 * @returns The session id.
 */
async function createText(server: FastifyInstance, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await server.inject({
    method: "POST",
    url: "/api/sessions",
    payload: { caseId: CASE_ID, personaId: PERSONA, mode: "text", ...extra },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json<CreateSessionResponse>();
  expect(body.mode).toBe("text");
  return body.sessionId;
}

/**
 * Post one text turn.
 * @param server App.
 * @param id Session id.
 * @param req Turn request.
 * @returns The inject response.
 */
function turn(server: FastifyInstance, id: string, req: TextTurnRequest | Record<string, unknown>) {
  return server.inject({ method: "POST", url: `/api/sessions/${id}/turns`, payload: req });
}

/**
 * Post one text turn and parse the SSE body.
 * @param server App.
 * @param id Session id.
 * @param req Turn request.
 * @returns The events.
 */
async function turnEvents(server: FastifyInstance, id: string, req: TextTurnRequest): Promise<TextTurnEvent[]> {
  const res = await turn(server, id, req);
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toMatch(/^text\/event-stream/);
  return parseSse(res.body);
}

/**
 * End a session.
 * @param server App.
 * @param id Session id.
 * @returns The inject response.
 */
function end(server: FastifyInstance, id: string) {
  return server.inject({ method: "POST", url: `/api/sessions/${id}/end` });
}

/**
 * Text of all deltas.
 * @param events Turn events.
 * @returns Joined delta text.
 */
function deltaText(events: TextTurnEvent[]): string {
  return events.flatMap((e) => (e.type === "patient_delta" ? [e.text] : [])).join("");
}

/**
 * The patient_done event of a turn.
 * @param events Turn events.
 * @returns The event, if any.
 */
function doneOf(events: TextTurnEvent[]): Extract<TextTurnEvent, { type: "patient_done" }> | undefined {
  return events.find((e): e is Extract<TextTurnEvent, { type: "patient_done" }> => e.type === "patient_done");
}

/**
 * Whether a turn stream has a state event of the given type.
 * @param events Turn events.
 * @param type VipStateEvent type.
 * @returns True if present.
 */
function hasState(events: TextTurnEvent[], type: string): boolean {
  return events.some((e) => e.type === "state" && e.event.type === type);
}

/**
 * Wait until a condition holds (polling every 10 ms).
 * @param cond Condition.
 * @param ms Max wait.
 * @returns Resolves when it holds; throws on timeout.
 */
async function waitFor(cond: () => boolean, ms = 2000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await sleep(10);
  }
}

describe("open turn", () => {
  it("streams the fixture event order; session_started matches the case file", async () => {
    const { app: server } = await start();
    const id = await createText(server);
    const events = await turnEvents(server, id, { kind: "open" });
    expect(collapse(events)).toEqual(collapse(FIXTURE_TEXT_OPEN_TURN));
    const persona = caseFile.personas.find((p) => p.id === PERSONA)!;
    expect(events[0]).toEqual({
      type: "state",
      event: {
        type: "session_started",
        sessionId: id,
        caseId: CASE_ID,
        personaId: PERSONA,
        personaName: persona.person.name,
        doorNote: caseFile.medical.scenario.doorNote,
      },
    });
    const fixtureDone = doneOf(FIXTURE_TEXT_OPEN_TURN)!;
    expect(doneOf(events)).toEqual({ type: "patient_done", turn: 0, text: deltaText(events), emotion: "neutral" });
    expect(deltaText(events)).toBe(fixtureDone.text);
    expect(events.filter((e) => e.type === "patient_delta").length).toBeGreaterThan(1);
  });

  it("sends the CORS header on the SSE response", async () => {
    const { app: server } = await start();
    const id = await createText(server);
    const res = await server.inject({
      method: "POST",
      url: `/api/sessions/${id}/turns`,
      headers: { origin: "http://localhost:5173" },
      payload: { kind: "open" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
});

describe("student turn", () => {
  it("'Do you smoke?' in tutor mode matches the fixture order and says the vague smoking text", async () => {
    const { app: server } = await start({ env: DEBUG_ENV });
    const id = await createText(server, { debug: true });
    await turnEvents(server, id, { kind: "open" });
    const events = await turnEvents(server, id, { kind: "student", text: "Do you smoke?" });
    expect(collapse(events)).toEqual(collapse(FIXTURE_TEXT_STUDENT_TURN));
    const smoking = caseFile.medical.facts.find((f) => f.id === "F-smoking")!;
    expect(doneOf(events)).toMatchObject({ turn: 1, text: smoking.vague });
  });
});

describe("debug gating", () => {
  it("no debug requested: no turn_debug, end returns {}", async () => {
    const { app: server } = await start({ env: DEBUG_ENV });
    const id = await createText(server);
    await turnEvents(server, id, { kind: "open" });
    const events = await turnEvents(server, id, { kind: "student", text: "Do you smoke?" });
    expect(hasState(events, "turn_debug")).toBe(false);
    const res = await end(server, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({});
  });

  it("debug requested without ALLOW_DEBUG: no turn_debug, end returns {}", async () => {
    const { app: server } = await start();
    const id = await createText(server, { debug: true });
    await turnEvents(server, id, { kind: "open" });
    const events = await turnEvents(server, id, { kind: "student", text: "Do you smoke?" });
    expect(hasState(events, "turn_debug")).toBe(false);
    expect((await end(server, id)).json()).toEqual({});
  });

  it("debug with ALLOW_DEBUG: end returns the snapshot", async () => {
    const { app: server } = await start({ env: DEBUG_ENV });
    const id = await createText(server, { debug: true });
    await turnEvents(server, id, { kind: "open" });
    const res = await end(server, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ snapshot: { sessionId: id, caseId: CASE_ID } });
  });
});

describe("turn guards", () => {
  it("rejects a bad body with 400 before looking up the session", async () => {
    const { app: server } = await start();
    const res = await turn(server, "nope", { kind: "exam" });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe("invalid_body");
  });

  it("answers an unknown session with 404 session_not_found", async () => {
    const { app: server } = await start();
    const res = await turn(server, "nope", { kind: "open" });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>()).toEqual({ error: "session_not_found" });
    expect((await end(server, "nope")).statusCode).toBe(404);
  });

  it("student before open → 400 open_first; open twice → 400 already_open", async () => {
    const { app: server } = await start();
    const id = await createText(server);
    const first = await turn(server, id, { kind: "student", text: "Hello" });
    expect(first.statusCode).toBe(400);
    expect(first.json<ApiError>()).toEqual({ error: "open_first" });
    await turnEvents(server, id, { kind: "open" });
    const again = await turn(server, id, { kind: "open" });
    expect(again.statusCode).toBe(400);
    expect(again.json<ApiError>()).toEqual({ error: "already_open" });
  });

  it("a second turn while one is in flight → 409 turn_in_flight; the first still completes", async () => {
    const g = gatedFactory();
    const { app: server } = await start({ engineFactory: g.factory });
    const id = await createText(server);
    const first = turn(server, id, { kind: "open" });
    await g.entered();
    const second = await turn(server, id, { kind: "student", text: "Do you smoke?" });
    expect(second.statusCode).toBe(409);
    expect(second.json<ApiError>()).toEqual({ error: "turn_in_flight" });
    g.release();
    const res = await first;
    expect(res.statusCode).toBe(200);
    expect(doneOf(parseSse(res.body))).toBeDefined();
    const next = await turnEvents(server, id, { kind: "student", text: "Do you smoke?" });
    expect(doneOf(next)).toBeDefined();
  });
});

describe("diagnostic orders (#77)", () => {
  it("an order during a turn in flight returns 200, reaches that turn's stream and leaves the turn intact", async () => {
    const g = gatedFactory();
    const { app: server, log } = await start({ engineFactory: g.factory });
    const id = await createText(server);
    const pending = turn(server, id, { kind: "open" });
    await g.entered();
    const res = await server.inject({ method: "POST", url: `/api/sessions/${id}/order`, payload: { method: "ecg" } });
    expect(res.statusCode).toBe(200);
    const { result } = res.json<{ result: unknown }>();
    g.release();
    const opened = await pending;
    expect(opened.statusCode).toBe(200);
    const events = parseSse(opened.body);
    expect(events).toContainEqual({ type: "state", event: { type: "diagnostic_result", result } });
    expect(doneOf(events)).toBeDefined();
    await waitFor(() => (log.lines.get(id)?.length ?? 0) === 1);
    expect(log.orders.get(id)?.map((o) => o.method)).toEqual(["ecg"]);
  });
});

describe("diagnostic orders from speech (#135)", () => {
  /**
   * Fake engine whose student-turn replies carry `orders` on their plan, as a brain turn would.
   * @param orders The plan's orders.
   * @returns The factory.
   */
  const orderingFactory = (orders: NonNullable<TurnPlan["orders"]>): PatientEngineFactory => ({
    create(opts) {
      const engine = fakeEngineFactory.create(opts);
      return {
        sessionId: engine.sessionId,
        caseId: engine.caseId,
        personaId: engine.personaId,
        profile: engine.profile,
        open: (signal) => engine.open(signal),
        respond: async (text, o) => {
          const reply = await engine.respond(text, o);
          return { ...reply, plan: { ...reply.plan, orders } };
        },
        commit: (id, spoken) => engine.commit(id, spoken),
        snapshot: () => engine.snapshot(),
      };
    },
  });
  /**
   * @param events Turn stream events.
   * @returns The diagnostic results on the stream, in order.
   */
  const resultsOf = (events: TextTurnEvent[]) =>
    events.flatMap((e) => (e.type === "state" && e.event.type === "diagnostic_result" ? [e.event.result] : []));

  it("a text turn whose reply carries an order has diagnostic_result on its stream, before the reply text", async () => {
    const { app: server, log } = await start({ engineFactory: orderingFactory([{ method: "xray", region: "chest" }, { method: "mri" }]) });
    const id = await createText(server);
    expect(resultsOf(await turnEvents(server, id, { kind: "open" }))).toEqual([]);
    const events = await turnEvents(server, id, { kind: "student", text: "I'm going to order a chest X-ray." });
    expect(resultsOf(events)).toEqual([expect.objectContaining({ method: "xray", region: "chest", available: true })]);
    const at = events.findIndex((e) => e.type === "state" && e.event.type === "diagnostic_result");
    expect(at).toBeLessThan(events.findIndex((e) => e.type === "patient_delta"));
    expect(doneOf(events)).toBeDefined();
    await waitFor(() => (log.lines.get(id)?.length ?? 0) === 2);
    expect(log.orders.get(id)?.map((o) => [o.method, o.region, o.source])).toEqual([["xray", "chest", "speech"]]);
    expect(log.lines.get(id)?.at(-1)?.events).toEqual(expect.arrayContaining(["order:xray:chest", "order_incomplete:mri"]));
  });

  it("ORDER_SPEECH=off: the same turn carries no diagnostic_result", async () => {
    const before = process.env.ORDER_SPEECH;
    process.env.ORDER_SPEECH = "off";
    try {
      const { app: server, log } = await start({ engineFactory: orderingFactory([{ method: "ecg" }]) });
      const id = await createText(server);
      await turnEvents(server, id, { kind: "open" });
      expect(resultsOf(await turnEvents(server, id, { kind: "student", text: "Let's get an ECG." }))).toEqual([]);
      expect(log.orders.get(id)).toBeUndefined();
    } finally {
      if (before === undefined) delete process.env.ORDER_SPEECH;
      else process.env.ORDER_SPEECH = before;
    }
  });
});

describe("session end", () => {
  it("end trigger: session_ended last, next turn 409, end still returns the stored snapshot, then 404", async () => {
    const { app: server } = await start({ env: DEBUG_ENV });
    const id = await createText(server, { debug: true });
    await turnEvents(server, id, { kind: "open" });
    const events = await turnEvents(server, id, { kind: "student", text: "Thank you, that's all." });
    expect(events.at(-1)).toMatchObject({ type: "state", event: { type: "session_ended", reason: "end_trigger" } });
    const next = await turn(server, id, { kind: "student", text: "One more thing" });
    expect(next.statusCode).toBe(409);
    expect(next.json<ApiError>()).toEqual({ error: "session_ended" });
    const res = await end(server, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ snapshot: { sessionId: id, ended: true } });
    expect((await end(server, id)).statusCode).toBe(404);
  });

  it("end while a turn is in flight: the stream gets session_ended(user) and no patient_done; the line is still logged", async () => {
    const g = gatedFactory();
    g.release();
    const { app: server, log } = await start({ engineFactory: g.factory });
    const id = await createText(server);
    await turnEvents(server, id, { kind: "open" });
    g.arm();
    const pending = turn(server, id, { kind: "student", text: "Do you smoke?" });
    await g.entered();
    const ended = await end(server, id);
    expect(ended.statusCode).toBe(200);
    expect(ended.json()).toEqual({});
    g.release();
    const res = await pending;
    expect(res.statusCode).toBe(200);
    const events = parseSse(res.body);
    expect(events).toContainEqual({ type: "state", event: { type: "session_ended", reason: "user" } });
    expect(doneOf(events)).toBeUndefined();
    await waitFor(() => (log.lines.get(id)?.length ?? 0) === 2);
    expect(log.lines.get(id)?.[1]).toMatchObject({ interrupted: true });
    await waitFor(() => log.closed.has(id));
    expect((await end(server, id)).statusCode).toBe(404);
  });
});

describe("turn log and leaks", () => {
  it("writes one text line per turn with firstAudioMs; student-mode streams carry no hidden data", async () => {
    const { app: server, log } = await start({ env: DEBUG_ENV });
    const id = await createText(server);
    const bodies: string[] = [];
    for (const req of [
      { kind: "open" },
      { kind: "student", text: "Do you smoke?" },
      { kind: "student", text: "Do you get chest pain?" },
    ] as TextTurnRequest[]) {
      const res = await turn(server, id, req);
      expect(res.statusCode).toBe(200);
      bodies.push(res.body);
    }
    const lines = log.lines.get(id) ?? [];
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toMatchObject({ mode: "text", interrupted: false });
      expect(line.latency.firstAudioMs).toBeDefined();
    }
    for (const body of bodies) {
      expect(body).not.toContain('"F-');
      expect(body).not.toContain("truth");
      expect(body).not.toContain("snapshot");
      expect(body).not.toContain("turn_debug");
    }
  });
});

describe("loopback", () => {
  /**
   * Listen on an ephemeral loopback port.
   * @param server App.
   * @returns Base URL.
   */
  async function listen(server: FastifyInstance): Promise<string> {
    await server.listen({ port: 0, host: "127.0.0.1" });
    const addr = server.server.address();
    if (!addr || typeof addr === "string") throw new Error("no address");
    return `http://127.0.0.1:${addr.port}`;
  }

  it("T9: a client abort after the first delta commits the sent prefix as interrupted", async () => {
    const { app: server, log } = await start();
    const base = await listen(server);
    const id = await createText(server);
    const ac = new AbortController();
    const res = await fetch(`${base}/api/sessions/${id}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "open" }),
      signal: ac.signal,
    });
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes('"type":"patient_delta"')) {
      const { value, done } = await reader.read();
      if (done) throw new Error("stream ended before the first delta");
      text += decoder.decode(value, { stream: true });
    }
    ac.abort();
    await reader.read().catch(() => undefined);
    await waitFor(() => (log.lines.get(id)?.length ?? 0) === 1);
    const opener = caseFile.personas.find((p) => p.id === PERSONA)!.opener;
    const line = log.lines.get(id)![0]!;
    expect(line.interrupted).toBe(true);
    expect(line.patientHeard.length).toBeLessThan(opener.length);
    expect(opener.startsWith(line.patientHeard)).toBe(true);
  });

  it("T10: a client that leaves during request processing does not leave the session busy", async () => {
    const { app: server } = await start();
    let gate = true;
    let destroyedAtHandler: boolean | undefined;
    let markEntered = (): void => undefined;
    let markLeft = (): void => undefined;
    const entered = new Promise<void>((r) => (markEntered = r));
    const left = new Promise<void>((r) => (markLeft = r));
    // Holds the first turn request before its handler until the client's socket has closed, whatever the timing.
    server.addHook("preHandler", async (req, reply) => {
      if (!gate || !req.url.endsWith("/turns")) return;
      gate = false;
      markEntered();
      if (!req.raw.socket.destroyed) await once(req.raw.socket, "close");
      destroyedAtHandler = reply.raw.destroyed;
      markLeft();
    });
    const base = await listen(server);
    const id = await createText(server);
    const port = Number(new URL(base).port);
    const body = JSON.stringify({ kind: "open" });
    const socket = connect(port, "127.0.0.1");
    await new Promise<void>((r) => socket.once("connect", () => r()));
    socket.write(
      `POST /api/sessions/${id}/turns HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
    await entered;
    socket.destroy();
    await left;
    // Lets the first request's handler run (and return at the destroyed-socket guard) before the next request.
    await sleep(50);
    expect(destroyedAtHandler).toBe(true);
    const res = await fetch(`${base}/api/sessions/${id}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    expect(hasState(events, "session_started")).toBe(true);
    expect(doneOf(events)).toBeDefined();
  });
});
