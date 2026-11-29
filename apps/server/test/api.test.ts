/** S1.1: health, cases, CORS, error bodies, env config and body schemas (fastify.inject, no network). */
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FileCaseRepository, IMAGE_BANK, lookupDiagnostic, normalStudy } from "@vip/engine";
import type { ApiError, CaseSummary, CreateSessionResponse, HealthResponse, OrderResponse, SetDebugResponse } from "@vip/shared";
import { loadServerConfig } from "../src/config.js";
import { ApiHttpError, toApiError } from "../src/errors.js";
import { parseCreateSession, parseOrder, parseTextTurn } from "../src/schemas.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

const HIDDEN_KEY = /^(facts|truth|rules|conditions|medical|biography)$/;
const LIVEKIT = { url: "ws://localhost:7880", apiKey: "devkey", apiSecret: "secret" };

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Build a server from test deps and keep it for afterEach.
 * @param over Same overrides as testDeps.
 * @returns The Fastify instance.
 */
async function start(over: Parameters<typeof testDeps>[0] = {}): Promise<FastifyInstance> {
  app = await buildServer(testDeps(over).deps);
  return app;
}

/**
 * Collect every object key in a JSON value, recursively.
 * @param value Parsed JSON.
 * @returns All keys found at any depth.
 */
function allKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(allKeys);
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([k, v]) => [k, ...allKeys(v)]);
  }
  return [];
}

describe("GET /api/health", () => {
  it("reports engine, voice false and debugAllowed false by default", async () => {
    const res = await (await start()).inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json<HealthResponse>()).toEqual({ ok: true, engine: "fake", voice: false, debugAllowed: false });
  });

  it("reports voice true with LiveKit env and debugAllowed true with ALLOW_DEBUG", async () => {
    const server = await start({ env: { ALLOW_DEBUG: "true" }, config: { livekit: LIVEKIT, engine: "real" } });
    const res = await server.inject({ method: "GET", url: "/api/health" });
    expect(res.json<HealthResponse>()).toEqual({ ok: true, engine: "real", voice: true, debugAllowed: true });
  });
});

describe("GET /api/cases", () => {
  it("lists every valid repo case with two personas and no hidden case data", async () => {
    const expected = (await new FileCaseRepository(join(REPO_ROOT, "cases")).list()).cases;
    const res = await (await start()).inject({ method: "GET", url: "/api/cases" });
    expect(res.statusCode).toBe(200);
    const body = res.json<CaseSummary[]>();
    expect(body).toHaveLength(expected.length);
    expect(body.map((c) => c.caseId)).toEqual(expected.map((c) => c.caseId));
    for (const c of body) expect(c.personas).toHaveLength(2);
    expect(allKeys(body).filter((k) => HIDDEN_KEY.test(k))).toEqual([]);
    expect(res.body).not.toContain('"F-');
  });

  it("matches the case files for door note and persona names", async () => {
    const expected = (await new FileCaseRepository(join(REPO_ROOT, "cases")).list()).cases;
    const body = (await (await start()).inject({ method: "GET", url: "/api/cases" })).json<CaseSummary[]>();
    expected.forEach((c, i) => {
      expect(body[i]?.doorNote).toBe(c.medical.scenario.doorNote);
      expect(body[i]?.personas.map((p) => p.name)).toEqual(c.personas.map((p) => p.person.name));
    });
  });
});

describe("POST /api/sessions (text)", () => {
  const body = { caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text" };

  it("creates a text session: 201 { mode, sessionId }", async () => {
    const res = await (await start()).inject({ method: "POST", url: "/api/sessions", payload: body });
    expect(res.statusCode).toBe(201);
    const json = res.json<{ mode: string; sessionId: string }>();
    expect(Object.keys(json).sort()).toEqual(["mode", "sessionId"]);
    expect(json.mode).toBe("text");
    expect(json.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ["unknown case", { ...body, caseId: "nope-001" }, "unknown_case"],
    ["unknown persona", { ...body, personaId: "P-nobody" }, "unknown_persona"],
    ["bad body", { ...body, mode: "video" }, "invalid_body"],
  ])("answers %s with 400", async (_name, payload, code) => {
    const res = await (await start()).inject({ method: "POST", url: "/api/sessions", payload });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe(code);
  });

  it("answers an empty JSON body with 400 invalid_body", async () => {
    const res = await (await start()).inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "content-type": "application/json" },
      payload: "",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>()).toEqual({ error: "invalid_body" });
  });

  it("answers a throwing engine factory with 503 engine_unavailable and its message", async () => {
    const server = await start({
      engineFactory: {
        create: () => {
          throw new Error("not implemented yet");
        },
      },
    });
    const res = await server.inject({ method: "POST", url: "/api/sessions", payload: body });
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>()).toEqual({ error: "engine_unavailable", details: "not implemented yet" });
  });
});

describe("GET /api/diagnostic-images/:id (#133, D-LM4)", () => {
  it.each(IMAGE_BANK.map((e) => e.id))("serves %s with image, cache and nosniff headers and a non-empty body", async (id) => {
    const res = await (await start()).inject({ method: "GET", url: `/api/diagnostic-images/${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^image\/(jpeg|png)$/);
    expect(res.headers["cache-control"]).toBe("private, max-age=3600");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.rawPayload.length).toBeGreaterThan(1000);
    expect(Number(res.headers["content-length"])).toBe(res.rawPayload.length);
    // JPEG (FF D8) or PNG (89 50) magic bytes: the file really is the image type the header claims
    const jpeg = res.rawPayload[0] === 0xff && res.rawPayload[1] === 0xd8;
    expect(res.headers["content-type"]).toBe(jpeg ? "image/jpeg" : "image/png");
  });

  it("serves the URL a chest X-ray order returns, without a session", async () => {
    const server = await start();
    const id = (await server.inject({ method: "POST", url: "/api/sessions", payload: { caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text" } })).json<CreateSessionResponse>().sessionId;
    const ordered = await server.inject({ method: "POST", url: `/api/sessions/${id}/order`, payload: { method: "xray", region: "chest" } });
    const image = ordered.json<OrderResponse>().result.image;
    // P-downplayer is male: the male normal film (#194).
    expect(image).toEqual({ url: `/api/diagnostic-images/${normalStudy("xray", "chest", "male")?.id}`, attribution: normalStudy("xray", "chest", "male")?.attribution });
    expect((await server.inject({ method: "GET", url: image?.url ?? "" })).statusCode).toBe(200);
  });

  it.each([
    ["an unknown id of the right shape", "ib-00000000"],
    ["an uppercase id", (IMAGE_BANK[0]?.id ?? "").toUpperCase()],
    ["a path with ..%2F", `..%2F${IMAGE_BANK[0]?.id}`],
    ["a traversal to a case file", "..%2Fangina-stable-001.case.json"],
    ["a file name instead of an id", IMAGE_BANK[0]?.file ?? ""],
    ["the credits file", "CREDITS.md"],
    ["an id with a suffix", `${IMAGE_BANK[0]?.id}%00.jpg`],
  ])("answers 404 not_found for %s", async (_name, id) => {
    const res = await (await start()).inject({ method: "GET", url: `/api/diagnostic-images/${id}` });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>()).toEqual({ error: "not_found" });
  });

  it("answers 404 when the bank file is missing in the cases directory", async () => {
    const { deps } = testDeps();
    app = await buildServer({ ...deps, engineConfig: { ...deps.engineConfig, casesDir: join(REPO_ROOT, "docs") } });
    const res = await app.inject({ method: "GET", url: `/api/diagnostic-images/${IMAGE_BANK[0]?.id}` });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>()).toEqual({ error: "not_found" });
  });
});

describe("POST /api/sessions/:id/order (#77)", () => {
  const body = { caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text" };

  /**
   * Create a text session.
   * @param server App.
   * @returns The session id.
   */
  async function createText(server: FastifyInstance): Promise<string> {
    const res = await server.inject({ method: "POST", url: "/api/sessions", payload: body });
    return res.json<CreateSessionResponse>().sessionId;
  }

  /**
   * Post one order.
   * @param server App.
   * @param id Session id.
   * @param payload Request body.
   * @returns The inject response.
   */
  function order(server: FastifyInstance, id: string, payload: unknown) {
    return server.inject({ method: "POST", url: `/api/sessions/${id}/order`, payload: payload as Record<string, unknown> });
  }

  it("answers 200 with the case's result before open, in student mode, repeatedly, and logs every order", async () => {
    const { deps, log } = testDeps();
    app = await buildServer(deps);
    const caseFile = await deps.cases.get("angina-stable-001");
    const id = await createText(app);
    for (const method of ["labs", "ecg", "mri", "labs"] as const) {
      const res = await order(app, id, { method });
      expect(res.statusCode).toBe(200);
      expect(res.json<OrderResponse>()).toEqual({ result: lookupDiagnostic(caseFile!, method, undefined, { patientSex: "male" }) });
    }
    expect(log.orders.get(id)?.map((o) => [o.kind, o.mode, o.turn, o.method])).toEqual([
      ["order", "text", 0, "labs"],
      ["order", "text", 0, "ecg"],
      ["order", "text", 0, "mri"],
      ["order", "text", 0, "labs"],
    ]);
    expect(log.lines.get(id)).toBeUndefined(); // no turn line, the engine was never called
  });

  it("answers an order with a region with that region's result and logs the region (#132)", async () => {
    const { deps, log } = testDeps();
    app = await buildServer(deps);
    const caseFile = await deps.cases.get("angina-stable-001");
    const id = await createText(app);
    for (const [method, region] of [["xray", "chest"], ["mri", "knee"], ["labs", "chest"]] as const) {
      const res = await order(app, id, { method, region });
      expect(res.statusCode).toBe(200);
      expect(res.json<OrderResponse>()).toEqual({ result: lookupDiagnostic(caseFile!, method, region, { patientSex: "male" }) });
    }
    expect(log.orders.get(id)?.map((o) => [o.method, o.region, o.source])).toEqual([
      ["xray", "chest", "button"],
      ["mri", "knee", "button"],
      ["labs", undefined, "button"],
    ]);
    // Tutor data stays out of the HTTP answer.
    const res = await order(app, id, { method: "xray", region: "chest" });
    expect(res.json<OrderResponse>().result.region).toBe("chest");
    expect(res.body).not.toMatch(/indication|plausible|not_relevant/);
  });

  it.each([
    ["unknown method", { method: "ct" }],
    ["missing method", {}],
    ["unknown region", { method: "xray", region: "elbow" }],
    ["region not a string", { method: "xray", region: 1 }],
  ])("answers %s with 400 invalid_body", async (_name, payload) => {
    const server = await start();
    const id = await createText(server);
    const res = await order(server, id, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe("invalid_body");
  });

  it("answers no body with 400 invalid_body", async () => {
    const server = await start();
    const id = await createText(server);
    const res = await server.inject({ method: "POST", url: `/api/sessions/${id}/order` });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe("invalid_body");
  });

  it("answers an unknown id and an id after /end with 404 session_not_found", async () => {
    const server = await start();
    expect((await order(server, "nope", { method: "labs" })).json<ApiError>()).toEqual({ error: "session_not_found" });
    const id = await createText(server);
    expect((await server.inject({ method: "POST", url: `/api/sessions/${id}/end` })).statusCode).toBe(200);
    const res = await order(server, id, { method: "labs" });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>()).toEqual({ error: "session_not_found" });
  });

  it("answers a voice session with 400 not_a_text_session", async () => {
    const server = await start({ config: { livekit: LIVEKIT } });
    const res = await server.inject({ method: "POST", url: "/api/sessions", payload: { ...body, mode: "voice" } });
    const id = res.json<CreateSessionResponse>().sessionId;
    const o = await order(server, id, { method: "labs" });
    expect(o.statusCode).toBe(400);
    expect(o.json<ApiError>()).toEqual({ error: "not_a_text_session" });
  });

  it("answers a session that ended by its end trigger (still stored) with 409 session_ended", async () => {
    const { deps, log } = testDeps();
    app = await buildServer(deps);
    const id = await createText(app);
    await app.inject({ method: "POST", url: `/api/sessions/${id}/turns`, payload: { kind: "open" } });
    await app.inject({ method: "POST", url: `/api/sessions/${id}/turns`, payload: { kind: "student", text: "Thank you, that's all." } });
    const res = await order(app, id, { method: "labs" });
    expect(res.statusCode).toBe(409);
    expect(res.json<ApiError>()).toEqual({ error: "session_ended" });
    expect(log.orders.get(id)).toBeUndefined();
  });
});

describe("errors", () => {
  it("answers an unknown route with 404 ApiError", async () => {
    const res = await (await start()).inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>()).toEqual({ error: "not_found" });
  });

  it("maps a malformed JSON body on a JSON route to 400 invalid_body", async () => {
    const server = await start();
    server.post("/test/echo", async (req) => req.body);
    const res = await server.inject({ method: "POST", url: "/test/echo", headers: { "content-type": "application/json" }, payload: "{oops" });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>()).toEqual({ error: "invalid_body" });
  });

  it("maps a thrown error to 500 internal without details", async () => {
    const server = await start();
    server.get("/test/boom", async () => {
      throw new Error("secret stack detail");
    });
    const res = await server.inject({ method: "GET", url: "/test/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json<ApiError>()).toEqual({ error: "internal" });
  });

  describe("toApiError", () => {
    it("keeps status, code and details of an ApiHttpError", () => {
      expect(toApiError(new ApiHttpError(409, "turn_in_flight", { a: 1 }))).toEqual({
        status: 409,
        body: { error: "turn_in_flight", details: { a: 1 } },
      });
      expect(toApiError(new ApiHttpError(404, "session_not_found"))).toEqual({ status: 404, body: { error: "session_not_found" } });
    });

    it("maps Fastify body errors to invalid_body and 415 to unsupported_media_type", () => {
      const fst = (code: string, statusCode: number): Error => Object.assign(new Error(code), { code, statusCode });
      expect(toApiError(fst("FST_ERR_CTP_INVALID_JSON_BODY", 400))).toEqual({ status: 400, body: { error: "invalid_body" } });
      expect(toApiError(fst("FST_ERR_CTP_EMPTY_JSON_BODY", 400))).toEqual({ status: 400, body: { error: "invalid_body" } });
      expect(toApiError(fst("FST_ERR_CTP_INVALID_MEDIA_TYPE", 415))).toEqual({ status: 415, body: { error: "unsupported_media_type" } });
    });

    it("maps anything else to 500 internal", () => {
      expect(toApiError(new Error("x"))).toEqual({ status: 500, body: { error: "internal" } });
      expect(toApiError("string thrown")).toEqual({ status: 500, body: { error: "internal" } });
    });
  });
});

describe("CORS", () => {
  it("echoes the allowed origin", async () => {
    const res = await (await start()).inject({ method: "GET", url: "/api/health", headers: { origin: "http://localhost:5173" } });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("sends no allow-origin header to another origin", async () => {
    const res = await (await start()).inject({ method: "GET", url: "/api/health", headers: { origin: "http://evil.example" } });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("loadServerConfig", () => {
  it("treats blank values as unset and fills defaults", () => {
    expect(loadServerConfig({ ENGINE: "", PORT: " " })).toEqual({
      engine: "real",
      port: 8787,
      webOrigin: "http://localhost:5173",
      livekit: undefined,
    });
  });

  /** #81 / D-CM46: an unset ENGINE defaults to the real engine. */
  it("defaults an unset ENGINE to real (#81)", () => {
    expect(loadServerConfig({}).engine).toBe("real");
    expect(loadServerConfig({ ENGINE: "fake" }).engine).toBe("fake");
  });

  it("reads every value and LiveKit only when all three vars are set", () => {
    const env = { ENGINE: "real", PORT: "9000", WEB_ORIGIN: "http://x:1", LIVEKIT_URL: LIVEKIT.url, LIVEKIT_API_KEY: "devkey", LIVEKIT_API_SECRET: "secret" };
    expect(loadServerConfig(env)).toEqual({ engine: "real", port: 9000, webOrigin: "http://x:1", livekit: LIVEKIT });
    expect(loadServerConfig({ ...env, LIVEKIT_API_SECRET: " " }).livekit).toBeUndefined();
  });

  it("throws on an invalid PORT or ENGINE", () => {
    expect(() => loadServerConfig({ PORT: "x" })).toThrow(/PORT/);
    expect(() => loadServerConfig({ PORT: "70000" })).toThrow(/PORT/);
    expect(() => loadServerConfig({ ENGINE: "gpt" })).toThrow(/ENGINE/);
  });
});

describe("schemas", () => {
  /**
   * Run a parser and return the ApiHttpError it throws.
   * @param fn Parser call.
   * @returns The thrown error.
   */
  function thrown(fn: () => unknown): ApiHttpError {
    try {
      fn();
    } catch (e) {
      if (e instanceof ApiHttpError) return e;
      throw e;
    }
    throw new Error("expected ApiHttpError");
  }

  it("parses a valid create-session body and strips unknown keys", () => {
    expect(parseCreateSession({ caseId: "c1", personaId: "P-a", mode: "text", extra: 1 })).toEqual({ caseId: "c1", personaId: "P-a", mode: "text" });
    expect(parseCreateSession({ caseId: "c1", personaId: "P-a", mode: "voice", debug: true, pipeline: "realtime" })).toEqual({
      caseId: "c1",
      personaId: "P-a",
      mode: "voice",
      debug: true,
      pipeline: "realtime",
    });
  });

  it.each([
    ["null", null],
    ["missing caseId", { personaId: "P-a", mode: "text" }],
    ["empty caseId", { caseId: "", personaId: "P-a", mode: "text" }],
    ["bad personaId", { caseId: "c1", personaId: "a", mode: "text" }],
    ["bare P-", { caseId: "c1", personaId: "P-", mode: "text" }],
    ["bad mode", { caseId: "c1", personaId: "P-a", mode: "video" }],
    ["bad pipeline", { caseId: "c1", personaId: "P-a", mode: "voice", pipeline: "x" }],
    ["debug not boolean", { caseId: "c1", personaId: "P-a", mode: "text", debug: "yes" }],
  ])("rejects a create-session body with %s as 400 invalid_body", (_name, body) => {
    const e = thrown(() => parseCreateSession(body));
    expect(e.status).toBe(400);
    expect(e.code).toBe("invalid_body");
    expect(e.details).toBeDefined();
  });

  it("parses open and student turns, trimming the text", () => {
    expect(parseTextTurn({ kind: "open" })).toEqual({ kind: "open" });
    expect(parseTextTurn({ kind: "student", text: "  Do you smoke?  ", extra: 1 })).toEqual({ kind: "student", text: "Do you smoke?" });
  });

  it("parses an order body for each method and strips unknown keys (#77)", () => {
    for (const method of ["xray", "mri", "labs", "ecg"] as const) expect(parseOrder({ method, extra: 1 })).toEqual({ method });
  });

  it("parses an order body with a region; no region key without one (#132)", () => {
    expect(parseOrder({ method: "xray", region: "chest", extra: 1 })).toEqual({ method: "xray", region: "chest" });
    expect("region" in parseOrder({ method: "xray" })).toBe(false);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["unknown region", { method: "xray", region: "elbow" }],
    ["unknown method", { method: "ct" }],
    ["upper-case method", { method: "ECG" }],
    ["method not a string", { method: 1 }],
  ])("rejects an order body with %s as 400 invalid_body (#77)", (_name, body) => {
    const e = thrown(() => parseOrder(body));
    expect(e.status).toBe(400);
    expect(e.code).toBe("invalid_body");
  });

  it.each([
    ["undefined", undefined],
    ["unknown kind", { kind: "exam" }],
    ["student without text", { kind: "student" }],
    ["blank text", { kind: "student", text: "   " }],
    ["text over 2000 chars", { kind: "student", text: "a".repeat(2001) }],
  ])("rejects a turn body with %s as 400 invalid_body", (_name, body) => {
    const e = thrown(() => parseTextTurn(body));
    expect(e.status).toBe(400);
    expect(e.code).toBe("invalid_body");
  });
});

describe("POST /api/sessions/:id/debug (#129)", () => {
  const body = { caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text" };

  /**
   * Create a text session.
   * @param server App.
   * @param debug Debug flag of the create request.
   * @returns The session id.
   */
  async function createText(server: FastifyInstance, debug = false): Promise<string> {
    const res = await server.inject({ method: "POST", url: "/api/sessions", payload: { ...body, debug } });
    return res.json<CreateSessionResponse>().sessionId;
  }

  /**
   * Post the debug switch.
   * @param server App.
   * @param id Session id.
   * @param payload Request body.
   * @returns The inject response.
   */
  function setDebug(server: FastifyInstance, id: string, payload: unknown) {
    return server.inject({ method: "POST", url: `/api/sessions/${id}/debug`, payload: payload as Record<string, unknown> });
  }

  /**
   * Run one turn and return its SSE body.
   * @param server App.
   * @param id Session id.
   * @param payload Turn request.
   * @returns The response body.
   */
  async function turn(server: FastifyInstance, id: string, payload: unknown): Promise<string> {
    const res = await server.inject({ method: "POST", url: `/api/sessions/${id}/turns`, payload: payload as Record<string, unknown> });
    return res.body;
  }

  it("switches turn_debug on from the next turn and off again; case_debug comes back in the response", async () => {
    const server = await start({ env: { ALLOW_DEBUG: "true" } });
    const id = await createText(server, false);
    expect(await turn(server, id, { kind: "open" })).not.toContain("turn_debug");
    const on = await setDebug(server, id, { debug: true });
    expect(on.statusCode).toBe(200);
    expect(on.json<SetDebugResponse>().debug).toBe(true);
    const next = await turn(server, id, { kind: "student", text: "Do you smoke?" });
    expect(next).toContain("turn_debug");
    const off = await setDebug(server, id, { debug: false });
    expect(off.json<SetDebugResponse>()).toEqual({ debug: false });
    expect(await turn(server, id, { kind: "student", text: "Any pain?" })).not.toContain("turn_debug");
    const end = await server.inject({ method: "POST", url: `/api/sessions/${id}/end` });
    expect(end.json<object>()).not.toHaveProperty("snapshot");
  });

  it("returns case_debug on every off -> on switch, not when already on", async () => {
    const server = await start({ env: { ALLOW_DEBUG: "true" } });
    const id = await createText(server, false);
    await turn(server, id, { kind: "open" });
    const first = (await setDebug(server, id, { debug: true })).json<SetDebugResponse>();
    expect(first.caseDebug?.caseId).toBe("angina-stable-001");
    expect((await setDebug(server, id, { debug: true })).json<SetDebugResponse>()).toEqual({ debug: true }); // already on
    await setDebug(server, id, { debug: false });
    expect((await setDebug(server, id, { debug: true })).json<SetDebugResponse>().caseDebug?.caseId).toBe("angina-stable-001");
  });

  it("answers a session that ended by its end trigger (still stored) with 409 session_ended", async () => {
    const server = await start({ env: { ALLOW_DEBUG: "true" } });
    const id = await createText(server);
    await turn(server, id, { kind: "open" });
    await turn(server, id, { kind: "student", text: "Thank you, that's all." });
    const res = await setDebug(server, id, { debug: true });
    expect(res.statusCode).toBe(409);
    expect(res.json<ApiError>()).toEqual({ error: "session_ended" });
  });

  it("ALLOW_DEBUG off forces debug off: the switch is ignored and no turn_debug flows", async () => {
    const server = await start();
    const id = await createText(server, true);
    expect((await setDebug(server, id, { debug: true })).json<SetDebugResponse>()).toEqual({ debug: false });
    await turn(server, id, { kind: "open" });
    expect(await turn(server, id, { kind: "student", text: "Do you smoke?" })).not.toContain("turn_debug");
  });

  it.each([
    ["missing debug", {}],
    ["non-boolean debug", { debug: "yes" }],
  ])("answers %s with 400 invalid_body", async (_name, payload) => {
    const server = await start({ env: { ALLOW_DEBUG: "true" } });
    const id = await createText(server);
    const res = await setDebug(server, id, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe("invalid_body");
  });

  it("answers an unknown id with 404 and a voice session with 400 not_a_text_session", async () => {
    const server = await start({ env: { ALLOW_DEBUG: "true" }, config: { livekit: LIVEKIT } });
    expect((await setDebug(server, "nope", { debug: true })).json<ApiError>()).toEqual({ error: "session_not_found" });
    const res = await server.inject({ method: "POST", url: "/api/sessions", payload: { ...body, mode: "voice" } });
    const voice = await setDebug(server, res.json<CreateSessionResponse>().sessionId, { debug: true });
    expect(voice.statusCode).toBe(400);
    expect(voice.json<ApiError>()).toEqual({ error: "not_a_text_session" });
  });
});
