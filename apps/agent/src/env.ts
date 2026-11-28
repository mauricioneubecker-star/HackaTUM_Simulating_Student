/** Agent environment switches (README §6): `ENGINE` and `VOICE_PIPELINE`. */
import { z } from "zod";
import { DEFAULT_VOICE_PIPELINE, type VoicePipeline } from "@vip/shared";

const envSchema = z.object({
  ENGINE: z.enum(["fake", "real"]).default("real"),
  VOICE_PIPELINE: z.enum(["cascade", "realtime"]).optional(),
});

/** Validated agent env. */
export interface AgentEnv {
  engine: "fake" | "real";
  /** Pipeline default when the dispatch metadata has none. */
  voicePipeline: VoicePipeline;
}

/**
 * Read and validate the agent's own env vars.
 * @param env Environment (usually process.env).
 * @returns Validated values with defaults (`real` per D-CM46, `cascade`).
 * @throws If a value is not one of the allowed options.
 */
export function readAgentEnv(env: Record<string, string | undefined>): AgentEnv {
  const parsed = envSchema.parse({
    ENGINE: env.ENGINE || undefined,
    VOICE_PIPELINE: env.VOICE_PIPELINE || undefined,
  });
  return { engine: parsed.ENGINE, voicePipeline: parsed.VOICE_PIPELINE ?? DEFAULT_VOICE_PIPELINE };
}
