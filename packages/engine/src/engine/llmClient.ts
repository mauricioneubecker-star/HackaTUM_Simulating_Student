/**
 * The only place an LLM client is built (T-CM2 owns; T-CM3 wires its clients in during its S1.6 — touchpoint).
 * Agent, server and CLI call `createLlmClient(cfg)` and pass the result to `factory.create({ llm })`.
 */
import { join } from "node:path";
import { DEFAULT_LLM_MODE, type CreateLlmClient, type EngineConfig, type EngineEnvConfig, type LlmClient } from "@vip/shared";
import { createLlmClientFor, createLlmWarmup, warmupEnabledFromEnv, type LlmWarmup } from "../llm/index.js";
import { createUsageRecorder, withUsageRecording } from "../usage/index.js";
import { findRepoRoot } from "./config.js";

/** Client that yields nothing and never touches the network (also used by the contract suite's default). */
export const NOOP_LLM_CLIENT: LlmClient = {
  // eslint-disable-next-line require-yield
  stream: async function* () {
    // no items
  },
};

/**
 * Whether a config needs a real LLM client: `speaker === "llm"`, or a brain or analyzer model is set (T-CM3 S1.6), or the slow brain is on (#105).
 * The one rule shared by `createLlmClient` and the chat CLI's `--live` guard.
 * @param config Engine config (speaker, brainModel, analyzerModel).
 * @returns True when an LLM client (and, in `live` mode, paid calls) is needed.
 */
export function needsLlm(config: Pick<EngineConfig, "speaker" | "brainModel" | "analyzerModel"> & { slowBrain?: { enabled: boolean } }): boolean {
  return config.speaker === "llm" || Boolean(config.brainModel) || Boolean(config.analyzerModel) || config.slowBrain?.enabled === true;
}

/**
 * Build the LLM client for a session, picked by `config.llmMode` (D-CM21).
 * T-CM3 S1.6: an LLM is needed only if `speaker === "llm"` or a brain/analyzer model is set; otherwise the
 * no-op client, whatever `llmMode` says. `live` resolves its key lazily (first request), so building never throws.
 * @param config Engine config (llmMode, speaker, models; `casesDir` when it is an EngineEnvConfig).
 * @param opts apiKey for `live`; `usage` recorder for `live` (#72; default: file recorder, source "cli").
 * @returns The no-op client, or T-CM3's OpenAI / Replay / Fake client by mode.
 */
export const createLlmClient: CreateLlmClient = (config, opts) => {
  if (!needsLlm(config)) return NOOP_LLM_CLIENT;
  const mode = config.llmMode ?? DEFAULT_LLM_MODE;
  const casesDir = (config as Partial<EngineEnvConfig>).casesDir ?? join(findRepoRoot(), "cases");
  switch (mode) {
    case "replay":
    case "fake":
      return createLlmClientFor(mode, { openai: { apiKey: opts?.apiKey }, replay: { casesDir } });
    case "live":
      // #72: every live call is recorded (callers pass their own recorder for source / session; default source "cli").
      return withUsageRecording(
        createLlmClientFor(mode, { openai: { apiKey: opts?.apiKey }, replay: { casesDir } }),
        opts?.usage ?? createUsageRecorder({ source: "cli" }),
      );
    default: {
      // Unvalidated input (e.g. a future CLI flag): still return a client, keep the compile-time exhaustiveness check.
      const unknownMode: never = mode;
      void unknownMode;
      return NOOP_LLM_CLIENT;
    }
  }
};

/**
 * The connection warmer for a session (#83 lever 2), or undefined when it would do nothing useful: no LLM needed,
 * not `live` mode (replay / fake never open a connection), or env `LLM_WARMUP` is off.
 * @param config Engine config (llmMode, speaker, speakerModel, brainModel, analyzerModel).
 * @param opts apiKey (default env `OPENAI_API_KEY`), env (default process.env) and optional event sink.
 * @returns The warmer (`warm(reason)` is fire-and-forget, free: `GET /v1/models/{model}`), or undefined.
 */
export function createLlmWarmupFor(
  config: Pick<EngineConfig, "llmMode" | "speaker" | "speakerModel" | "brainModel" | "analyzerModel">,
  opts: { apiKey?: string; env?: Record<string, string | undefined>; onEvent?: (event: string) => void } = {},
): LlmWarmup | undefined {
  if (!needsLlm(config) || (config.llmMode ?? DEFAULT_LLM_MODE) !== "live") return undefined;
  if (!warmupEnabledFromEnv(opts.env ?? process.env)) return undefined;
  const model = config.speaker === "llm" ? config.speakerModel : (config.brainModel ?? config.analyzerModel);
  if (!model) return undefined;
  return createLlmWarmup({
    model,
    ...(opts.apiKey !== undefined ? { apiKey: opts.apiKey } : {}),
    ...(opts.onEvent ? { onEvent: opts.onEvent } : {}),
  });
}
