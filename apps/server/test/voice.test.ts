/** S1.5: voice sessions issue a LiveKit join token that dispatches the patient agent (local signing, no network). */
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { TokenVerifier } from "livekit-server-sdk";
import { AGENT_NAME, type ApiError, type CreateSessionResponse } from "@vip/shared";
import { createVoiceToken } from "../src/voiceToken.js";
import { buildServer } from "../src/server.js";
import { jwtPayload, testDeps } from "./helpers.js";

const LIVEKIT = { url: "ws://localhost:7880", apiKey: "devkey", apiSecret: "secret" };
const BODY = { caseId: "angina-stable-001", personaId: "P-downplayer", mode: "voice" };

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
 * Create a voice session and return its 201 body.
 * @param server App.
 * @param extra Extra body fields.
 * @returns The voice response.
 */
async function createVoice(
  server: FastifyInstance,
  extra: Record<string, unknown> = {},
): Promise<Extract<CreateSessionResponse, { mode: "voice" }>> {
  const res = await server.inject({ method: "POST", url: "/api/sessions", payload: { ...BODY, ...extra } });
  expect(res.statusCode).toBe(201);
  const body = res.json<CreateSessionResponse>();
  if (body.mode !== "voice") throw new Error("expected a voice session");
  return body;
}

describe("POST /api/sessions (voice)", () => {
  it("answers 503 voice_unavailable without LiveKit env", async () => {
    const res = await (await start()).inject({ method: "POST", url: "/api/sessions", payload: BODY });
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>()).toEqual({ error: "voice_unavailable" });
  });

  it("issues a verifiable token that dispatches the agent with the metadata", async () => {
    const server = await start({ config: { livekit: LIVEKIT } });
    const body = await createVoice(server);
    expect(body.livekitUrl).toBe(LIVEKIT.url);
    expect(body.roomName).toBe(`vip-${body.sessionId}`);
    await expect(new TokenVerifier("devkey", "secret").verify(body.token)).resolves.toBeDefined();
    await expect(new TokenVerifier("devkey", "other").verify(body.token)).rejects.toThrow();
    const p = jwtPayload(body.token);
    expect(p.sub).toBe(`student-${body.sessionId}`);
    expect(p.video).toMatchObject({ roomJoin: true, room: body.roomName, canPublish: true, canSubscribe: true, canPublishData: true });
    expect(p.roomConfig.agents[0].agentName).toBe(AGENT_NAME);
    expect(JSON.parse(p.roomConfig.agents[0].metadata)).toEqual({
      sessionId: body.sessionId,
      caseId: BODY.caseId,
      personaId: BODY.personaId,
      debug: false,
    });
    expect(p.exp - p.nbf).toBeLessThanOrEqual(900);
  });

  it("copies the pipeline; rejects an unknown pipeline with 400", async () => {
    const server = await start({ config: { livekit: LIVEKIT } });
    const body = await createVoice(server, { pipeline: "realtime" });
    expect(JSON.parse(jwtPayload(body.token).roomConfig.agents[0].metadata).pipeline).toBe("realtime");
    const bad = await server.inject({ method: "POST", url: "/api/sessions", payload: { ...BODY, pipeline: "x" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<ApiError>().error).toBe("invalid_body");
  });

  it("forces debug false without ALLOW_DEBUG and keeps it with ALLOW_DEBUG", async () => {
    const off = await createVoice(await start({ config: { livekit: LIVEKIT } }), { debug: true });
    expect(JSON.parse(jwtPayload(off.token).roomConfig.agents[0].metadata).debug).toBe(false);
    await app?.close();
    const on = await createVoice(await start({ config: { livekit: LIVEKIT }, env: { ALLOW_DEBUG: "true" } }), { debug: true });
    expect(JSON.parse(jwtPayload(on.token).roomConfig.agents[0].metadata).debug).toBe(true);
  });

  it("validates the case and persona before LiveKit", async () => {
    const res = await (await start({ config: { livekit: LIVEKIT } })).inject({
      method: "POST",
      url: "/api/sessions",
      payload: { ...BODY, personaId: "P-nobody" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error).toBe("unknown_persona");
  });

  it("answers /turns and /end for a voice session with 400 not_a_text_session", async () => {
    const server = await start({ config: { livekit: LIVEKIT } });
    const { sessionId } = await createVoice(server);
    const t = await server.inject({ method: "POST", url: `/api/sessions/${sessionId}/turns`, payload: { kind: "open" } });
    expect(t.statusCode).toBe(400);
    expect(t.json<ApiError>()).toEqual({ error: "not_a_text_session" });
    const e = await server.inject({ method: "POST", url: `/api/sessions/${sessionId}/end` });
    expect(e.statusCode).toBe(400);
    expect(e.json<ApiError>()).toEqual({ error: "not_a_text_session" });
  });
});

describe("createVoiceToken", () => {
  it("returns the room name vip-<sessionId>", async () => {
    const meta = { sessionId: "s-1", caseId: "c", personaId: "P-a" as const, debug: false };
    const { token, roomName } = await createVoiceToken(meta, LIVEKIT);
    expect(roomName).toBe("vip-s-1");
    expect(jwtPayload(token).iss).toBe("devkey");
  });
});
