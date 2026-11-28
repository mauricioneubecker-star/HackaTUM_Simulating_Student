/**
 * Dev token script (brief §4.1): `npm run token -w @vip/agent -- --case <id> --persona <P-id> [--debug]`.
 * Prints a join token whose room config dispatches the `vip-patient` agent with the DispatchMetadata.
 * T-CM5's server issues the real tokens with the same construction.
 */
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { AGENT_NAME, type DispatchMetadata, type PersonaId } from "@vip/shared";
import dotenv from "dotenv";
import { findRepoRoot } from "@vip/engine";

/**
 * Build a student join token that dispatches the patient agent into room `vip-<sessionId>`.
 * @param meta Dispatch metadata (sent as the agent dispatch metadata JSON).
 * @param env Environment with LIVEKIT_API_KEY and LIVEKIT_API_SECRET.
 * @returns The signed JWT (15 min ttl).
 * @throws If the API key or secret is missing.
 */
export async function buildToken(
  meta: DispatchMetadata,
  env: Record<string, string | undefined>,
): Promise<string> {
  const key = env.LIVEKIT_API_KEY;
  const secret = env.LIVEKIT_API_SECRET;
  if (!key || !secret) throw new Error("LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not set");
  const at = new AccessToken(key, secret, { identity: `student-${meta.sessionId}`, ttl: "15m" });
  at.addGrant({
    roomJoin: true,
    room: `vip-${meta.sessionId}`,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(meta) })],
  });
  return at.toJwt();
}

/**
 * CLI entry: parse flags, print URL and token.
 * @param argv Arguments after the script name.
 * @returns Nothing.
 */
async function main(argv: string[]): Promise<void> {
  dotenv.config({ path: join(findRepoRoot(import.meta.dirname), ".env"), quiet: true });
  const { values } = parseArgs({
    args: argv,
    options: { case: { type: "string" }, persona: { type: "string" }, debug: { type: "boolean", default: false } },
  });
  if (!values.case || !values.persona) {
    console.error("usage: npm run token -w @vip/agent -- --case <id> --persona <P-id> [--debug]");
    process.exit(1);
  }
  const meta: DispatchMetadata = {
    sessionId: `s-${randomUUID().slice(0, 8)}`,
    caseId: values.case,
    personaId: values.persona as PersonaId,
    debug: values.debug ?? false,
  };
  const token = await buildToken(meta, process.env);
  console.log(`LIVEKIT_URL=${process.env.LIVEKIT_URL ?? "ws://localhost:7880"}`);
  console.log(`room=vip-${meta.sessionId}\n`);
  console.log(token);
  console.log("\nJoin: https://agents-playground.livekit.io (manual: URL + token above)");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
