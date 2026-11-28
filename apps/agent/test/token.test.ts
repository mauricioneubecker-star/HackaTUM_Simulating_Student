import { describe, expect, it } from "vitest";
import { AGENT_NAME, type DispatchMetadata } from "@vip/shared";
import { buildToken } from "../scripts/token.js";

const meta: DispatchMetadata = { sessionId: "s-abc", caseId: "angina-stable-001", personaId: "P-downplayer", debug: true };

/**
 * Decode a JWT payload without verifying.
 * @param jwt Token.
 * @returns Payload object.
 */
function payload(jwt: string): any {
  return JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"));
}

describe("buildToken", () => {
  it("grants the room and dispatches the agent with the metadata", async () => {
    const p = payload(await buildToken(meta, { LIVEKIT_API_KEY: "devkey", LIVEKIT_API_SECRET: "secret" }));
    expect(p.iss).toBe("devkey");
    expect(p.sub).toBe("student-s-abc");
    expect(p.video).toMatchObject({ roomJoin: true, room: "vip-s-abc", canPublish: true, canSubscribe: true, canPublishData: true });
    const agent = p.roomConfig.agents[0];
    expect(agent.agentName).toBe(AGENT_NAME);
    expect(JSON.parse(agent.metadata)).toEqual(meta);
    expect(p.exp - p.nbf).toBeLessThanOrEqual(900);
  });

  it("throws without credentials", async () => {
    await expect(buildToken(meta, {})).rejects.toThrow(/LIVEKIT_API_KEY/);
  });
});
