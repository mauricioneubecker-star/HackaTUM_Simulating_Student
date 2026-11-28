/** LiveKit join tokens for voice sessions (same construction as apps/agent/scripts/token.ts). */
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { AGENT_NAME, type DispatchMetadata } from "@vip/shared";
import type { LiveKitEnv } from "./config.js";

/**
 * Sign a student join token for room `vip-<sessionId>` whose room config dispatches the patient agent
 * with `meta` as its metadata. Signing is local (no LiveKit call).
 * @param meta Dispatch metadata for the agent.
 * @param lk LiveKit API key and secret.
 * @returns The JWT (TTL 15 min) and the room name.
 */
export async function createVoiceToken(meta: DispatchMetadata, lk: LiveKitEnv): Promise<{ token: string; roomName: string }> {
  const roomName = `vip-${meta.sessionId}`;
  const at = new AccessToken(lk.apiKey, lk.apiSecret, { identity: `student-${meta.sessionId}`, ttl: "15m" });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta) })],
  });
  return { token: await at.toJwt(), roomName };
}
