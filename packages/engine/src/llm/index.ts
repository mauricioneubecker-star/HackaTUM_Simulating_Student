/**
 * LLM clients behind the `LlmClient` seam: OpenAI (live), Replay (free, D-CM21), Fake (unit tests).
 */
import type { LlmClient, LlmMode } from "@vip/shared";
import { FakeLlmClient, type FakeLlmOptions } from "./fake.js";
import { createOpenAiLlmClient, type OpenAiLlmOptions } from "./openai.js";
import { createReplayLlmClient, type ReplayLlmOptions } from "./replay.js";

export { FakeLlmClient, type FakeLlmOptions } from "./fake.js";
export { createOpenAiLlmClient, buildOpenAiParams, type OpenAiLlmOptions } from "./openai.js";
export { createReplayLlmClient, mulberry32, normalizeUtterance, type ReplayLlmOptions } from "./replay.js";
export { modelParams } from "./util.js";
export {
  DEFAULT_KEEPALIVE_MS,
  createKeepAliveDispatcher,
  keepAliveMsFromEnv,
  sharedKeepAliveDispatcher,
} from "./keepAlive.js";
export {
  WARMUP_MIN_INTERVAL_MS,
  createLlmWarmup,
  warmupEnabledFromEnv,
  type LlmWarmup,
  type LlmWarmupOptions,
} from "./warmup.js";

/** Per-mode dependencies for `createLlmClientFor`. */
export interface LlmClientDeps {
  /** Options for `live`. */
  openai?: OpenAiLlmOptions;
  /** Options for `replay` (required there). */
  replay?: ReplayLlmOptions;
  /** Script and options for `fake` (default: one empty reply). */
  fake?: { script: string[] | ((req: import("@vip/shared").LlmRequest) => string); opts?: FakeLlmOptions };
}

/**
 * Pick the client for an LLM mode (called by T-CM2's `createLlmClient`).
 * @param mode `live` -> OpenAI, `replay` -> Replay, `fake` -> Fake.
 * @param deps Options per mode.
 * @returns The client.
 */
export function createLlmClientFor(mode: LlmMode, deps: LlmClientDeps = {}): LlmClient {
  switch (mode) {
    case "live":
      return createOpenAiLlmClient(deps.openai);
    case "replay":
      if (!deps.replay) throw new Error("createLlmClientFor: replay mode needs deps.replay (casesDir)");
      return createReplayLlmClient(deps.replay);
    case "fake":
      return new FakeLlmClient(deps.fake?.script ?? [], deps.fake?.opts);
  }
}
