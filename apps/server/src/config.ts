/** Server env → ServerConfig (ENGINE, PORT, WEB_ORIGIN, LIVEKIT_*); engine vars are read by loadEngineConfig. */
import { z } from "zod";

/** LiveKit credentials for voice tokens; present only when all three LIVEKIT_* vars are set. */
export interface LiveKitEnv {
  url: string;
  apiKey: string;
  apiSecret: string;
}

/** Process-level server settings. */
export interface ServerConfig {
  engine: "fake" | "real";
  port: number;
  webOrigin: string;
  livekit: LiveKitEnv | undefined;
}

const EnvSchema = z.object({
  ENGINE: z.enum(["fake", "real"]).default("fake"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
});
type EnvKey = keyof typeof EnvSchema.shape;
const ENV_KEYS = Object.keys(EnvSchema.shape) as EnvKey[];

/**
 * Read the server's env vars, treating blank values as unset (dotenv writes `KEY=` as "").
 * @param env Usually `process.env` after dotenv has loaded `<root>/.env`.
 * @returns Config with defaults: ENGINE fake, PORT 8787, WEB_ORIGIN http://localhost:5173; `livekit` only if
 *   LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET are all set.
 * @throws `loadServerConfig: <VAR>: <reason>` for an invalid value (e.g. PORT=x, ENGINE=gpt).
 */
export function loadServerConfig(env: Record<string, string | undefined>): ServerConfig {
  const set: Partial<Record<EnvKey, string>> = {};
  for (const key of ENV_KEYS) {
    const value = env[key]?.trim();
    if (value) set[key] = value;
  }
  const parsed = EnvSchema.safeParse(set);
  if (!parsed.success) {
    const reasons = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`loadServerConfig: ${reasons.join("; ")}`);
  }
  const e = parsed.data;
  const livekit =
    e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET
      ? { url: e.LIVEKIT_URL, apiKey: e.LIVEKIT_API_KEY, apiSecret: e.LIVEKIT_API_SECRET }
      : undefined;
  return { engine: e.ENGINE, port: e.PORT, webOrigin: e.WEB_ORIGIN, livekit };
}
